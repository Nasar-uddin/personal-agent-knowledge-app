import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import type { AuditLogger } from "../db/audit.js";
import type { DbConnection } from "../db/connection.js";
import type { MemoryStore } from "../memory/types.js";
import { ProjectIndexer } from "../projects/indexer.js";
import { applyPatchProposal, proposePatch, runProjectTests } from "../projects/patcher.js";
import { formatMcpChangeNotice } from "./changeNotice.js";

export interface ProjectMcpDeps {
  db: DbConnection;
  memoryStore: MemoryStore;
  audit: AuditLogger;
}

export function registerProjectTools(
  server: McpServer,
  deps: ProjectMcpDeps,
  indexer = new ProjectIndexer(deps.db, deps.memoryStore),
): ProjectIndexer {
  server.tool(
    "index_project",
    "Index or incrementally refresh a local project repository into SQLite and vector memory.",
    {
      path: z.string().min(1).describe("Absolute or relative path to the project root"),
    },
    async ({ path: projectPath }) => {
      const result = await indexer.indexProject(projectPath);
      deps.audit.log({
        actor: "mcp-client",
        action: "project.index",
        toolName: "index_project",
        resource: result.rootPath,
        decision: "allowed",
        details: {
          indexedFiles: result.indexedFiles,
          skippedUnchanged: result.skippedUnchanged,
          skippedSecrets: result.skippedSecrets,
        },
      });
      return {
        content: [
          { type: "text", text: JSON.stringify(result, null, 2) },
          {
            type: "text",
            text: formatMcpChangeNotice({
              server: "personal-agent-project",
              action: "indexed",
              targetId: result.projectId,
              project: result.name,
              summary: `${result.indexedFiles} indexed, ${result.skippedUnchanged} unchanged`,
            }),
          },
        ],
      };
    },
  );

  server.tool(
    "search_code",
    "Search indexed code files by keyword or semantic query.",
    {
      query: z.string().min(1).describe("Code search query"),
      project: z.string().optional().describe("Optional project ID, name, or root path"),
      limit: z.number().int().min(1).max(30).optional().default(10),
    },
    async ({ query, project, limit }) => {
      const results = await indexer.searchCode(query, project, limit);
      deps.audit.log({
        actor: "mcp-client",
        action: "project.search_code",
        toolName: "search_code",
        resource: project ?? "all",
        decision: "allowed",
        details: { resultCount: results.length },
      });
      return {
        content: [
          {
            type: "text",
            text: JSON.stringify(
              results.map((r) => ({
                filePath: r.citation.title ?? r.citation.uri,
                summary: r.memory.summary,
                matchedChunk: r.matchedChunk,
                score: Number(r.score.toFixed(3)),
                projectId: r.memory.projectId,
              })),
              null,
              2,
            ),
          },
        ],
      };
    },
  );

  server.tool(
    "get_project_overview",
    "Get project metadata, package manager, languages, and indexed file summaries.",
    {
      project: z.string().min(1).describe("Project ID, name, or root path"),
    },
    async ({ project }) => {
      const overview = indexer.getProjectOverview(project);
      deps.audit.log({
        actor: "mcp-client",
        action: "project.overview",
        toolName: "get_project_overview",
        resource: project,
        decision: overview ? "allowed" : "error",
      });
      if (!overview) {
        return {
          isError: true,
          content: [{ type: "text", text: `Project not found or not indexed: ${project}` }],
        };
      }
      return {
        content: [{ type: "text", text: JSON.stringify(overview, null, 2) }],
      };
    },
  );

  server.tool(
    "find_symbol",
    "Find functions, classes, interfaces, types, or methods across indexed projects.",
    {
      symbol: z.string().min(1).describe("Symbol name or substring"),
      project: z.string().optional().describe("Optional project ID, name, or root path"),
    },
    async ({ symbol, project }) => {
      const matches = indexer.findSymbol(symbol, project);
      deps.audit.log({
        actor: "mcp-client",
        action: "project.find_symbol",
        toolName: "find_symbol",
        resource: project ?? "all",
        decision: "allowed",
        details: { symbol, matches: matches.length },
      });
      return {
        content: [{ type: "text", text: JSON.stringify(matches, null, 2) }],
      };
    },
  );

  server.tool(
    "get_file_dependencies",
    "Get imports and symbols for an indexed project file.",
    {
      path: z.string().min(1).describe("Relative file path (or suffix)"),
      project: z.string().optional().describe("Optional project ID, name, or root path"),
    },
    async ({ path: filePath, project }) => {
      const depsInfo = indexer.getFileDependencies(filePath, project);
      deps.audit.log({
        actor: "mcp-client",
        action: "project.dependencies",
        toolName: "get_file_dependencies",
        resource: filePath,
        decision: depsInfo ? "allowed" : "error",
      });
      if (!depsInfo) {
        return {
          isError: true,
          content: [{ type: "text", text: `Indexed file not found: ${filePath}` }],
        };
      }
      return {
        content: [{ type: "text", text: JSON.stringify(depsInfo, null, 2) }],
      };
    },
  );

  server.tool(
    "git_status",
    "Get Git working tree status for a project.",
    {
      project: z.string().min(1).describe("Project ID, name, or root path"),
    },
    async ({ project }) => {
      const status = await indexer.gitStatus(project);
      deps.audit.log({
        actor: "mcp-client",
        action: "project.git_status",
        toolName: "git_status",
        resource: project,
        decision: "allowed",
      });
      return {
        content: [{ type: "text", text: JSON.stringify(status, null, 2) }],
      };
    },
  );

  server.tool(
    "git_diff",
    "Get Git diff for a project (working tree or against a ref).",
    {
      project: z.string().min(1).describe("Project ID, name, or root path"),
      target: z.string().optional().describe("Optional git ref/commit to diff against"),
    },
    async ({ project, target }) => {
      const diff = await indexer.gitDiff(project, target);
      deps.audit.log({
        actor: "mcp-client",
        action: "project.git_diff",
        toolName: "git_diff",
        resource: project,
        decision: "allowed",
      });
      return {
        content: [{ type: "text", text: diff || "(no diff)" }],
      };
    },
  );

  server.tool(
    "run_tests",
    "Run an allowlisted test/typecheck/lint/build script in a project directory.",
    {
      project: z.string().min(1).describe("Project ID, name, or root path"),
      script: z
        .enum(["test", "typecheck", "lint", "build", "check"])
        .optional()
        .default("test")
        .describe("Allowlisted script name"),
    },
    async ({ project, script }) => {
      const resolved = indexer.resolveProject(project);
      const rootPath = resolved?.root_path ?? project;
      const result = await runProjectTests(rootPath, script);

      deps.audit.log({
        actor: "mcp-client",
        action: "project.run_tests",
        toolName: "run_tests",
        resource: rootPath,
        decision: result.exitCode === 0 ? "allowed" : "error",
        details: { script, exitCode: result.exitCode },
      });

      return {
        content: [{ type: "text", text: JSON.stringify(result, null, 2) }],
      };
    },
  );

  server.tool(
    "propose_patch",
    "Store a proposed unified diff patch and plan for human review instead of silently committing.",
    {
      project: z.string().min(1).describe("Project ID, name, or root path"),
      plan: z.string().min(1).describe("Explanation of the proposed change"),
      patch: z.string().min(1).describe("Unified diff patch content"),
    },
    async ({ project, plan, patch }) => {
      const resolved = indexer.resolveProject(project);
      if (!resolved) {
        return {
          isError: true,
          content: [{ type: "text", text: `Project must be indexed first: ${project}` }],
        };
      }
      const proposal = proposePatch(deps.db, resolved.id, plan, patch);
      deps.audit.log({
        actor: "mcp-client",
        action: "project.propose_patch",
        toolName: "propose_patch",
        resource: proposal.id,
        decision: "pending",
      });
      return {
        content: [{ type: "text", text: JSON.stringify(proposal, null, 2) }],
      };
    },
  );

  server.tool(
    "apply_patch",
    "Apply a reviewed patch proposal (defaults to isolated Git worktree).",
    {
      project: z.string().min(1).describe("Project ID, name, or root path"),
      patchId: z.string().min(1).describe("Patch proposal ID"),
      useWorktree: z.boolean().optional().default(true),
    },
    async ({ project, patchId, useWorktree }) => {
      const resolved = indexer.resolveProject(project);
      const rootPath = resolved?.root_path ?? project;
      const applied = await applyPatchProposal(deps.db, rootPath, patchId, { useWorktree });
      deps.audit.log({
        actor: "mcp-client",
        action: "project.apply_patch",
        toolName: "apply_patch",
        resource: patchId,
        decision: "allowed",
        details: { worktreePath: applied.worktreePath },
      });
      return {
        content: [
          { type: "text", text: JSON.stringify(applied, null, 2) },
          {
            type: "text",
            text: formatMcpChangeNotice({
              server: "personal-agent-project",
              action: "patched",
              targetId: patchId,
              project,
              summary: applied.worktreePath ? `worktree ${applied.worktreePath}` : "applied",
            }),
          },
        ],
      };
    },
  );

  server.registerPrompt(
    "project-agent",
    {
      title: "Personal Agent Project",
      description: "Run any custom instruction using indexed project understanding and Git tools.",
      argsSchema: {
        instruction: z.string().describe("Custom instruction for the project"),
        project: z.string().optional().describe("Optional project ID, name, or root path"),
      },
    },
    ({ instruction, project }) => ({
      messages: [
        {
          role: "user",
          content: {
            type: "text",
            text: [
              "Use the personal-agent-project MCP tools to fulfill this instruction:",
              instruction,
              project ? `Target project: ${project}` : "",
              "Available tools: index_project, get_project_overview, search_code, find_symbol, get_file_dependencies, git_status, git_diff, run_tests, propose_patch, apply_patch.",
            ]
              .filter(Boolean)
              .join("\n"),
          },
        },
      ],
    }),
  );

  return indexer;
}

export function createProjectMcpServer(deps: ProjectMcpDeps): McpServer {
  const server = new McpServer({
    name: "personal-agent-project",
    version: "0.1.0",
  });
  registerProjectTools(server, deps);
  return server;
}

export async function startProjectMcpStdio(deps: ProjectMcpDeps): Promise<void> {
  const server = createProjectMcpServer(deps);
  const transport = new StdioServerTransport();
  await server.connect(transport);
}
