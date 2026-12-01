import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { simpleGit } from "simple-git";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { openDatabase, type DbConnection } from "../src/db/connection.js";
import { runMigrations } from "../src/db/migrator.js";
import { NullVectorStore } from "../src/memory/chromaStore.js";
import { SqliteMemoryStore } from "../src/memory/sqliteMemoryStore.js";
import { analyzeSourceFile } from "../src/projects/analyzer.js";
import { detectProject } from "../src/projects/detector.js";
import { enumerateProjectFiles } from "../src/projects/enumerator.js";
import { ProjectIndexer } from "../src/projects/indexer.js";
import { applyPatchProposal, proposePatch } from "../src/projects/patcher.js";

describe("Phase 3: Project Understanding", () => {
  let db: DbConnection;
  let memoryStore: SqliteMemoryStore;
  let tmpRepo: string;

  beforeEach(async () => {
    db = openDatabase(":memory:");
    const mig = runMigrations(db);
    expect(mig.applied).toContain("002_patch_proposals.sql");
    memoryStore = new SqliteMemoryStore(db, new NullVectorStore());
    tmpRepo = fs.mkdtempSync(path.join(os.tmpdir(), "graphini-proj-"));

    fs.writeFileSync(
      path.join(tmpRepo, "package.json"),
      JSON.stringify({ name: "sample-app", scripts: { test: "echo ok" } }),
      "utf-8",
    );
    fs.mkdirSync(path.join(tmpRepo, "src"), { recursive: true });
    fs.mkdirSync(path.join(tmpRepo, "node_modules", "ignored-pkg"), { recursive: true });
    fs.writeFileSync(path.join(tmpRepo, "node_modules", "ignored-pkg", "index.js"), "export {}", "utf-8");
    fs.writeFileSync(path.join(tmpRepo, ".env"), "API_KEY=secret123", "utf-8");
    fs.writeFileSync(
      path.join(tmpRepo, "src", "auth.ts"),
      [
        "import crypto from 'node:crypto';",
        "// TODO: add token expiry check",
        "export class AuthService {",
        "  verifyToken(token: string): boolean {",
        "    return token.length > 0;",
        "  }",
        "}",
        "export function createSessionId(): string {",
        "  return crypto.randomUUID();",
        "}",
      ].join("\n"),
      "utf-8",
    );

    const git = simpleGit(tmpRepo);
    await git.init();
    await git.addConfig("user.email", "test@example.com");
    await git.addConfig("user.name", "Test User");
    await git.add(["package.json", "src/auth.ts"]);
    await git.commit("initial commit");
  });

  afterEach(() => {
    db.close();
    fs.rmSync(tmpRepo, { recursive: true, force: true });
  });

  it("detects project type and enumerates files safely without secrets or node_modules", () => {
    const info = detectProject(tmpRepo);
    expect(info.name).toBe("sample-app");
    expect(info.projectType).toBe("node");
    expect(info.packageManager).toBe("npm");

    const files = enumerateProjectFiles(tmpRepo);
    const paths = files.map((f) => f.relativePath);
    expect(paths).toContain("src/auth.ts");
    expect(paths).toContain("package.json");
    expect(paths.some((p) => p.includes("node_modules"))).toBe(false);
    expect(paths.some((p) => p.includes(".env"))).toBe(false);
  });

  it("extracts TypeScript symbols, imports, and TODOs", () => {
    const content = fs.readFileSync(path.join(tmpRepo, "src", "auth.ts"), "utf-8");
    const analysis = analyzeSourceFile("src/auth.ts", content, "typescript");

    expect(analysis.imports).toContain("node:crypto");
    expect(analysis.symbols.some((s) => s.name === "AuthService" && s.kind === "class")).toBe(true);
    expect(analysis.symbols.some((s) => s.name === "AuthService.verifyToken" && s.kind === "method")).toBe(true);
    expect(analysis.symbols.some((s) => s.name === "createSessionId" && s.kind === "function")).toBe(true);
    expect(analysis.todos.some((t) => t.includes("add token expiry check"))).toBe(true);
  });

  it("indexes a git repo incrementally, finds symbols/dependencies, and searches code", async () => {
    const indexer = new ProjectIndexer(db, memoryStore);
    const first = await indexer.indexProject(tmpRepo);

    expect(first.name).toBe("sample-app");
    expect(first.lastIndexedCommit).toBeTruthy();
    expect(first.indexedFiles).toBe(2);

    // Second run with no changes skips everything
    const second = await indexer.indexProject(tmpRepo);
    expect(second.indexedFiles).toBe(0);
    expect(second.skippedUnchanged).toBe(2);

    const symbols = indexer.findSymbol("verifyToken", first.projectId);
    expect(symbols).toHaveLength(1);
    expect(symbols[0].filePath).toBe("src/auth.ts");

    const deps = indexer.getFileDependencies("src/auth.ts", first.projectId);
    expect(deps?.imports).toContain("node:crypto");

    const codeResults = await indexer.searchCode("createSessionId", first.projectId);
    expect(codeResults).toHaveLength(1);
  });

  it("proposes and applies a patch proposal in an isolated worktree", async () => {
    const indexer = new ProjectIndexer(db, memoryStore);
    const idx = await indexer.indexProject(tmpRepo);

    const diff = [
      "diff --git a/src/auth.ts b/src/auth.ts",
      "--- a/src/auth.ts",
      "+++ b/src/auth.ts",
      "@@ -3,5 +3,5 @@",
      " export class AuthService {",
      "   verifyToken(token: string): boolean {",
      "-    return token.length > 0;",
      "+    return token.length > 8;",
      "   }",
      " }",
      "",
    ].join("\n");

    const proposal = proposePatch(db, idx.projectId, "Enforce minimum token length", diff);
    expect(proposal.status).toBe("pending");

    const applied = await applyPatchProposal(db, tmpRepo, proposal.id, { useWorktree: true });
    expect(applied.status).toBe("applied");
    expect(applied.worktreePath).toBeTruthy();

    if (applied.worktreePath) {
      const patchedContent = fs.readFileSync(path.join(applied.worktreePath, "src", "auth.ts"), "utf-8");
      expect(patchedContent).toContain("token.length > 8");
      // Main repo stays untouched until reviewed/merged
      const origContent = fs.readFileSync(path.join(tmpRepo, "src", "auth.ts"), "utf-8");
      expect(origContent).toContain("token.length > 0");
      fs.rmSync(applied.worktreePath, { recursive: true, force: true });
    }
  });
});
