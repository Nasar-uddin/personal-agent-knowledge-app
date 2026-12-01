import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { simpleGit } from "simple-git";
import type { DbConnection } from "../db/connection.js";
import type { MemoryStore } from "../memory/types.js";
import { analyzeSourceFile, type ExtractedSymbol } from "./analyzer.js";
import { detectProject } from "./detector.js";
import { containsSecretContent, enumerateProjectFiles } from "./enumerator.js";

export interface IndexProjectResult {
  projectId: string;
  name: string;
  rootPath: string;
  lastIndexedCommit?: string;
  totalFiles: number;
  indexedFiles: number;
  skippedUnchanged: number;
  skippedSecrets: number;
  removedFiles: number;
}

interface ProjectRow {
  id: string;
  name: string;
  root_path: string;
  project_type: string | null;
  package_manager: string | null;
  last_indexed_commit: string | null;
  metadata_json: string | null;
  created_at: string;
  updated_at: string;
}

interface ProjectFileRow {
  id: string;
  project_id: string;
  file_path: string;
  content_hash: string;
  language: string | null;
  summary: string | null;
  symbols_json: string | null;
  dependencies_json: string | null;
  updated_at: string;
}

function sha256(text: string): string {
  return crypto.createHash("sha256").update(text).digest("hex");
}

async function getHeadCommit(rootPath: string): Promise<string | undefined> {
  try {
    const git = simpleGit(rootPath);
    const isRepo = await git.checkIsRepo();
    if (!isRepo) return undefined;
    const head = (await git.revparse(["HEAD"])).trim();
    return head || undefined;
  } catch {
    return undefined;
  }
}

export class ProjectIndexer {
  constructor(
    private readonly db: DbConnection,
    private readonly memoryStore: MemoryStore,
  ) {}

  async indexProject(rootPath: string): Promise<IndexProjectResult> {
    const info = detectProject(rootPath);
    const now = new Date().toISOString();
    const headCommit = await getHeadCommit(info.rootPath);

    let existingProject = this.db
      .prepare("SELECT * FROM projects WHERE root_path = ?")
      .get(info.rootPath) as ProjectRow | undefined;

    const projectId = existingProject?.id ?? crypto.randomUUID();
    const metadataJson = JSON.stringify({
      scripts: info.scripts,
      manifestPath: info.manifestPath,
      readmePath: info.readmePath,
    });

    if (!existingProject) {
      this.db
        .prepare(
          `INSERT INTO projects (id, name, root_path, project_type, package_manager, last_indexed_commit, metadata_json, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          projectId,
          info.name,
          info.rootPath,
          info.projectType,
          info.packageManager,
          headCommit ?? null,
          metadataJson,
          now,
          now,
        );
    } else {
      this.db
        .prepare(
          `UPDATE projects
           SET name = ?, project_type = ?, package_manager = ?, last_indexed_commit = ?, metadata_json = ?, updated_at = ?
           WHERE id = ?`,
        )
        .run(
          info.name,
          info.projectType,
          info.packageManager,
          headCommit ?? null,
          metadataJson,
          now,
          projectId,
        );
    }

    const existingFiles = new Map<string, ProjectFileRow>();
    const rows = this.db
      .prepare("SELECT * FROM project_files WHERE project_id = ?")
      .all(projectId) as ProjectFileRow[];
    for (const r of rows) {
      existingFiles.set(r.file_path, r);
    }

    const enumerated = enumerateProjectFiles(info.rootPath);
    const seenPaths = new Set<string>();

    let indexedFiles = 0;
    let skippedUnchanged = 0;
    let skippedSecrets = 0;

    for (const file of enumerated) {
      seenPaths.add(file.relativePath);
      const content = fs.readFileSync(file.absolutePath, "utf-8");

      if (containsSecretContent(content)) {
        skippedSecrets++;
        continue;
      }

      const contentHash = sha256(content);
      const prev = existingFiles.get(file.relativePath);
      if (prev && prev.content_hash === contentHash) {
        skippedUnchanged++;
        continue;
      }

      const analysis = analyzeSourceFile(file.relativePath, content, file.language);
      const fileId = prev?.id ?? crypto.randomUUID();

      this.db
        .prepare(
          `INSERT INTO project_files (id, project_id, file_path, content_hash, language, summary, symbols_json, dependencies_json, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(project_id, file_path) DO UPDATE SET
             content_hash = excluded.content_hash,
             language = excluded.language,
             summary = excluded.summary,
             symbols_json = excluded.symbols_json,
             dependencies_json = excluded.dependencies_json,
             updated_at = excluded.updated_at`,
        )
        .run(
          fileId,
          projectId,
          file.relativePath,
          contentHash,
          file.language,
          analysis.summary,
          JSON.stringify(analysis.symbols),
          JSON.stringify(analysis.imports),
          now,
        );

      // Forget prior memory for this file if re-indexing
      const sourceId = `code:${projectId}:${file.relativePath}`;
      const priorMem = this.db
        .prepare("SELECT id FROM memories WHERE source_id = ? AND deleted_at IS NULL")
        .get(sourceId) as { id: string } | undefined;
      if (priorMem) {
        await this.memoryStore.forget(priorMem.id);
      }

      await this.memoryStore.remember({
        content,
        summary: analysis.summary,
        sourceType: "code",
        sourceId,
        sourceTitle: file.relativePath,
        sourceUri: `file://${file.absolutePath.replace(/\\/g, "/")}`,
        projectId,
        sensitivity: "normal",
        collectionName: "code",
        filePath: file.relativePath,
      });

      indexedFiles++;
    }

    let removedFiles = 0;
    for (const [relPath, row] of existingFiles.entries()) {
      if (!seenPaths.has(relPath)) {
        this.db.prepare("DELETE FROM project_files WHERE id = ?").run(row.id);
        const sourceId = `code:${projectId}:${relPath}`;
        const priorMem = this.db
          .prepare("SELECT id FROM memories WHERE source_id = ? AND deleted_at IS NULL")
          .get(sourceId) as { id: string } | undefined;
        if (priorMem) {
          await this.memoryStore.forget(priorMem.id);
        }
        removedFiles++;
      }
    }

    return {
      projectId,
      name: info.name,
      rootPath: info.rootPath,
      lastIndexedCommit: headCommit,
      totalFiles: enumerated.length,
      indexedFiles,
      skippedUnchanged,
      skippedSecrets,
      removedFiles,
    };
  }

  resolveProject(projectIdOrPathOrName: string): ProjectRow | null {
    const byId = this.db
      .prepare("SELECT * FROM projects WHERE id = ?")
      .get(projectIdOrPathOrName) as ProjectRow | undefined;
    if (byId) return byId;

    const abs = path.resolve(projectIdOrPathOrName);
    const byPath = this.db
      .prepare("SELECT * FROM projects WHERE root_path = ?")
      .get(abs) as ProjectRow | undefined;
    if (byPath) return byPath;

    const byName = this.db
      .prepare("SELECT * FROM projects WHERE name = ?")
      .get(projectIdOrPathOrName) as ProjectRow | undefined;
    return byName ?? null;
  }

  getProjectOverview(projectIdOrPathOrName: string) {
    const project = this.resolveProject(projectIdOrPathOrName);
    if (!project) return null;

    const files = this.db
      .prepare("SELECT file_path, language, summary, symbols_json FROM project_files WHERE project_id = ? ORDER BY file_path")
      .all(project.id) as Array<{
      file_path: string;
      language: string | null;
      summary: string | null;
      symbols_json: string | null;
    }>;

    const languageCounts: Record<string, number> = {};
    for (const f of files) {
      const lang = f.language ?? "unknown";
      languageCounts[lang] = (languageCounts[lang] ?? 0) + 1;
    }

    return {
      id: project.id,
      name: project.name,
      rootPath: project.root_path,
      projectType: project.project_type,
      packageManager: project.package_manager,
      lastIndexedCommit: project.last_indexed_commit,
      metadata: project.metadata_json ? JSON.parse(project.metadata_json) : {},
      fileCount: files.length,
      languages: languageCounts,
      files: files.slice(0, 100).map((f) => ({
        path: f.file_path,
        language: f.language,
        summary: f.summary,
      })),
    };
  }

  findSymbol(symbolQuery: string, projectIdOrName?: string) {
    const project = projectIdOrName ? this.resolveProject(projectIdOrName) : null;
    const rows = project
      ? (this.db
          .prepare("SELECT project_id, file_path, symbols_json FROM project_files WHERE project_id = ?")
          .all(project.id) as Array<{ project_id: string; file_path: string; symbols_json: string | null }>)
      : (this.db
          .prepare("SELECT project_id, file_path, symbols_json FROM project_files")
          .all() as Array<{ project_id: string; file_path: string; symbols_json: string | null }>);

    const needle = symbolQuery.toLowerCase();
    const matches: Array<{ projectId: string; filePath: string; symbol: ExtractedSymbol }> = [];

    for (const row of rows) {
      if (!row.symbols_json) continue;
      const symbols = JSON.parse(row.symbols_json) as ExtractedSymbol[];
      for (const sym of symbols) {
        if (sym.name.toLowerCase().includes(needle)) {
          matches.push({ projectId: row.project_id, filePath: row.file_path, symbol: sym });
        }
      }
    }

    return matches;
  }

  getFileDependencies(filePath: string, projectIdOrName?: string) {
    const normalized = filePath.replace(/\\/g, "/");
    const project = projectIdOrName ? this.resolveProject(projectIdOrName) : null;
    const row = project
      ? (this.db
          .prepare("SELECT file_path, dependencies_json, symbols_json FROM project_files WHERE project_id = ? AND file_path LIKE ?")
          .get(project.id, `%${normalized}`) as
          | { file_path: string; dependencies_json: string | null; symbols_json: string | null }
          | undefined)
      : (this.db
          .prepare("SELECT file_path, dependencies_json, symbols_json FROM project_files WHERE file_path LIKE ?")
          .get(`%${normalized}`) as
          | { file_path: string; dependencies_json: string | null; symbols_json: string | null }
          | undefined);

    if (!row) return null;
    return {
      filePath: row.file_path,
      imports: row.dependencies_json ? (JSON.parse(row.dependencies_json) as string[]) : [],
      symbols: row.symbols_json ? (JSON.parse(row.symbols_json) as ExtractedSymbol[]) : [],
    };
  }

  async searchCode(query: string, projectIdOrName?: string, limit = 10) {
    const project = projectIdOrName ? this.resolveProject(projectIdOrName) : null;
    return this.memoryStore.search(query, {
      projectId: project?.id ?? projectIdOrName,
      sourceType: "code",
      collectionName: "code",
      limit,
    });
  }

  async gitStatus(projectIdOrPath: string) {
    const project = this.resolveProject(projectIdOrPath);
    const rootPath = project?.root_path ?? path.resolve(projectIdOrPath);
    const git = simpleGit(rootPath);
    return git.status();
  }

  async gitDiff(projectIdOrPath: string, target?: string) {
    const project = this.resolveProject(projectIdOrPath);
    const rootPath = project?.root_path ?? path.resolve(projectIdOrPath);
    const git = simpleGit(rootPath);
    return target ? git.diff([target]) : git.diff();
  }
}
