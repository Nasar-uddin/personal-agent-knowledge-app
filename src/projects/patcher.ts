import { execFile } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { simpleGit } from "simple-git";
import type { DbConnection } from "../db/connection.js";
import { detectProject } from "./detector.js";

const execFileAsync = promisify(execFile);

const ALLOWED_SCRIPTS = new Set(["test", "typecheck", "lint", "build", "check"]);

export interface RunTestsResult {
  command: string;
  args: string[];
  cwd: string;
  exitCode: number;
  stdout: string;
  stderr: string;
}

export interface PatchProposal {
  id: string;
  projectId: string;
  plan: string;
  patchDiff: string;
  status: "pending" | "approved" | "applied" | "rejected";
  worktreePath?: string;
  createdAt: string;
  updatedAt: string;
}

export async function runProjectTests(
  rootPath: string,
  scriptName = "test",
): Promise<RunTestsResult> {
  if (!ALLOWED_SCRIPTS.has(scriptName)) {
    throw new Error(
      `Script "${scriptName}" is not allowlisted. Allowed: ${Array.from(ALLOWED_SCRIPTS).join(", ")}`,
    );
  }

  const info = detectProject(rootPath);
  const isWin = process.platform === "win32";
  let command: string;
  let args: string[];

  if (info.projectType === "node") {
    if (!info.scripts[scriptName]) {
      throw new Error(`Script "${scriptName}" not found in package.json for ${info.name}`);
    }
    const pm = info.packageManager === "unknown" ? "npm" : info.packageManager;
    command = isWin && (pm === "npm" || pm === "pnpm" || pm === "yarn") ? `${pm}.cmd` : pm;
    args = scriptName === "test" ? ["test"] : ["run", scriptName];
  } else if (info.projectType === "python") {
    command = "pytest";
    args = [];
  } else if (info.projectType === "rust") {
    command = "cargo";
    args = ["test"];
  } else if (info.projectType === "go") {
    command = "go";
    args = ["test", "./..."];
  } else {
    throw new Error(`Unsupported project type "${info.projectType}" for automated test execution`);
  }

  try {
    const { stdout, stderr } = await execFileAsync(command, args, {
      cwd: info.rootPath,
      timeout: 60_000,
      maxBuffer: 2 * 1024 * 1024,
      shell: isWin && command.endsWith(".cmd"),
    });
    return { command, args, cwd: info.rootPath, exitCode: 0, stdout, stderr };
  } catch (err: unknown) {
    const e = err as { code?: number; stdout?: string; stderr?: string; message?: string };
    return {
      command,
      args,
      cwd: info.rootPath,
      exitCode: typeof e.code === "number" ? e.code : 1,
      stdout: e.stdout ?? "",
      stderr: e.stderr ?? e.message ?? "Command failed",
    };
  }
}

export function proposePatch(
  db: DbConnection,
  projectId: string,
  plan: string,
  patchDiff: string,
): PatchProposal {
  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO patch_proposals (id, project_id, plan, patch_diff, status, created_at, updated_at)
     VALUES (?, ?, ?, ?, 'pending', ?, ?)`,
  ).run(id, projectId, plan, patchDiff, now, now);

  return {
    id,
    projectId,
    plan,
    patchDiff,
    status: "pending",
    createdAt: now,
    updatedAt: now,
  };
}

export async function applyPatchProposal(
  db: DbConnection,
  rootPath: string,
  patchId: string,
  options: { useWorktree?: boolean } = { useWorktree: true },
): Promise<PatchProposal> {
  const row = db
    .prepare("SELECT * FROM patch_proposals WHERE id = ?")
    .get(patchId) as
    | {
        id: string;
        project_id: string;
        plan: string;
        patch_diff: string;
        status: PatchProposal["status"];
        worktree_path: string | null;
        created_at: string;
        updated_at: string;
      }
    | undefined;

  if (!row) {
    throw new Error(`Patch proposal not found: ${patchId}`);
  }

  const absRoot = path.resolve(rootPath);
  const git = simpleGit(absRoot);
  let targetDir = absRoot;
  let worktreePath: string | undefined;

  if (options.useWorktree) {
    worktreePath = path.join(os.tmpdir(), `graphini-worktree-${patchId.slice(0, 8)}`);
    await git.raw(["worktree", "add", "--detach", worktreePath]);
    targetDir = worktreePath;
  }

  const patchFile = path.join(os.tmpdir(), `graphini-patch-${patchId.slice(0, 8)}.diff`);
  fs.writeFileSync(patchFile, row.patch_diff, "utf-8");

  try {
    const targetGit = simpleGit(targetDir);
    await targetGit.raw(["apply", "--whitespace=nowarn", patchFile]);
  } finally {
    fs.rmSync(patchFile, { force: true });
  }

  const now = new Date().toISOString();
  db.prepare(
    "UPDATE patch_proposals SET status = 'applied', worktree_path = ?, updated_at = ? WHERE id = ?",
  ).run(worktreePath ?? null, now, patchId);

  return {
    id: row.id,
    projectId: row.project_id,
    plan: row.plan,
    patchDiff: row.patch_diff,
    status: "applied",
    worktreePath,
    createdAt: row.created_at,
    updatedAt: now,
  };
}
