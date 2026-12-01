import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import type { AuditLogger } from "../db/audit.js";
import type { DbConnection } from "../db/connection.js";
import type { MemoryStore, Sensitivity, SourceType } from "../memory/types.js";
import { formatMcpChangeNotice } from "./changeNotice.js";

export { formatMcpChangeNotice };

export interface MemoryMcpDeps {
  db: DbConnection;
  memoryStore: MemoryStore;
  audit: AuditLogger;
}

export function createMemoryMcpServer(deps: MemoryMcpDeps): McpServer {
  const server = new McpServer({
    name: "personal-agent-memory",
    version: "0.1.0",
  });

  server.registerTool(
    "search_memory",
    {
      description:
        "Search personal memories, notes, documents, and knowledge (leave query empty to list all memories).",
      inputSchema: {
        query: z.string().optional().default("").describe("Search query text (optional; empty lists all)"),
        projectId: z.string().optional().describe("Optional project ID to scope search"),
        sourceType: z
          .enum(["chat", "note", "document", "code", "web"])
          .optional()
          .describe("Optional source type filter"),
        maxSensitivity: z
          .enum(["normal", "private", "secret"])
          .optional()
          .default("private")
          .describe("Maximum sensitivity level to return"),
        limit: z.number().int().min(1).max(50).optional().default(10),
      },
    },
    async ({ query, projectId, sourceType, maxSensitivity, limit }) => {
      const results = await deps.memoryStore.search(query, {
        projectId,
        sourceType: sourceType as SourceType | undefined,
        maxSensitivity: maxSensitivity as Sensitivity,
        limit,
      });

      deps.audit.log({
        actor: "mcp-client",
        action: "memory.search",
        toolName: "search_memory",
        resource: projectId ?? "all",
        sensitivity: maxSensitivity,
        decision: "allowed",
        details: { queryLength: query.length, resultCount: results.length },
      });

      return {
        content: [
          {
            type: "text",
            text: JSON.stringify(
              results.map((r) => ({
                id: r.memory.id,
                summary: r.memory.summary,
                matchedChunk: r.matchedChunk,
                score: Number(r.score.toFixed(3)),
                projectId: r.memory.projectId,
                sensitivity: r.memory.sensitivity,
                citation: r.citation,
              })),
              null,
              2,
            ),
          },
        ],
      };
    },
  );

  server.registerTool(
    "remember_fact",
    {
      description: "Store a confirmed personal or project fact in long-term memory.",
      inputSchema: {
        content: z.string().min(1).describe("Fact or note content to remember"),
        project: z.string().optional().describe("Optional project ID"),
        sensitivity: z
          .enum(["normal", "private", "secret"])
          .optional()
          .default("normal")
          .describe("Sensitivity level"),
        summary: z.string().optional().describe("Optional short summary"),
      },
    },
    async ({ content, project, sensitivity, summary }) => {
      if (sensitivity === "secret") {
        deps.audit.log({
          actor: "mcp-client",
          action: "memory.remember",
          toolName: "remember_fact",
          resource: project ?? "personal",
          sensitivity,
          decision: "denied",
          details: { reason: "Secrets must not be stored in SQLite/Chroma memory" },
        });
        return {
          isError: true,
          content: [
            {
              type: "text",
              text: "Refused: secret-level credentials must be stored in Windows Credential Manager or an encrypted secret store, not in memory.",
            },
          ],
        };
      }

      const memory = await deps.memoryStore.remember({
        content,
        summary,
        projectId: project,
        sensitivity: sensitivity as Sensitivity,
        sourceType: "note",
      });

      deps.audit.log({
        actor: "mcp-client",
        action: "memory.remember",
        toolName: "remember_fact",
        resource: memory.id,
        sensitivity,
        decision: "allowed",
        details: { projectId: project },
      });

      return {
        content: [
          {
            type: "text",
            text: JSON.stringify(memory, null, 2),
          },
          {
            type: "text",
            text: formatMcpChangeNotice({
              server: "personal-agent-memory",
              action: "remembered",
              targetId: memory.id,
              project: memory.projectId,
              summary: memory.summary,
            }),
          },
        ],
      };
    },
  );

  server.registerTool(
    "update_memory",
    {
      description: "Correct or update an existing memory by ID.",
      inputSchema: {
        id: z.string().min(1).describe("Memory ID"),
        content: z.string().min(1).describe("Updated content"),
        summary: z.string().optional().describe("Optional updated summary"),
      },
    },
    async ({ id, content, summary }) => {
      const updated = await deps.memoryStore.update(id, content, summary);
      deps.audit.log({
        actor: "mcp-client",
        action: "memory.update",
        toolName: "update_memory",
        resource: id,
        decision: updated ? "allowed" : "error",
      });

      if (!updated) {
        return {
          isError: true,
          content: [{ type: "text", text: `Memory not found: ${id}` }],
        };
      }

      return {
        content: [
          { type: "text", text: JSON.stringify(updated, null, 2) },
          {
            type: "text",
            text: formatMcpChangeNotice({
              server: "personal-agent-memory",
              action: "updated",
              targetId: updated.id,
              project: updated.projectId,
              summary: updated.summary,
            }),
          },
        ],
      };
    },
  );

  server.registerTool(
    "forget_memory",
    {
      description: "Delete a memory by ID from both SQLite and vector storage.",
      inputSchema: {
        id: z.string().min(1).describe("Memory ID to forget"),
      },
    },
    async ({ id }) => {
      const removed = await deps.memoryStore.forget(id);
      deps.audit.log({
        actor: "mcp-client",
        action: "memory.forget",
        toolName: "forget_memory",
        resource: id,
        decision: removed ? "allowed" : "error",
      });

      const content: Array<{ type: "text"; text: string }> = [
        {
          type: "text",
          text: removed ? `Forgot memory ${id}.` : `Memory not found: ${id}`,
        },
      ];
      if (removed) {
        content.push({
          type: "text",
          text: formatMcpChangeNotice({
            server: "personal-agent-memory",
            action: "forgotten",
            targetId: id,
          }),
        });
      }

      return { content };
    },
  );

  server.registerTool(
    "list_project_memories",
    {
      description: "List stored memories for a specific project.",
      inputSchema: {
        project: z.string().min(1).describe("Project ID"),
        maxSensitivity: z.enum(["normal", "private"]).optional().default("private"),
      },
    },
    async ({ project, maxSensitivity }) => {
      const memories = await deps.memoryStore.listByProject(
        project,
        maxSensitivity as Sensitivity,
      );
      deps.audit.log({
        actor: "mcp-client",
        action: "memory.list",
        toolName: "list_project_memories",
        resource: project,
        decision: "allowed",
        details: { count: memories.length },
      });

      return {
        content: [{ type: "text", text: JSON.stringify(memories, null, 2) }],
      };
    },
  );

  server.registerTool(
    "search_conversation_history",
    {
      description: "Search past imported and recorded chat messages by keyword and optional project.",
      inputSchema: {
        query: z.string().min(1).describe("Search keyword or phrase"),
        projectId: z.string().optional().describe("Optional project ID"),
        limit: z.number().int().min(1).max(50).optional().default(15),
      },
    },
    async ({ query, projectId, limit }) => {
      const conditions = ["m.content LIKE ?"];
      const params: unknown[] = [`%${query}%`];

      if (projectId) {
        conditions.push("c.project_id = ?");
        params.push(projectId);
      }

      const rows = deps.db
        .prepare(
          `SELECT m.id, m.conversation_id, c.title AS conversation_title, c.project_id,
                  m.role, m.content, m.created_at
           FROM messages m
           JOIN conversations c ON c.id = m.conversation_id
           WHERE ${conditions.join(" AND ")}
           ORDER BY m.created_at DESC
           LIMIT ?`,
        )
        .all(...params, limit);

      deps.audit.log({
        actor: "mcp-client",
        action: "conversation.search",
        toolName: "search_conversation_history",
        resource: projectId ?? "all",
        decision: "allowed",
      });

      return {
        content: [{ type: "text", text: JSON.stringify(rows, null, 2) }],
      };
    },
  );

  server.registerPrompt(
    "memory",
    {
      title: "Personal Agent Memory",
      description:
        "Run any memory instruction (list memories, generate project memory, remember, search, or forget).",
      argsSchema: {
        instruction: z
          .string()
          .optional()
          .describe("Custom instruction, e.g. 'show me the list of memory' or 'generate memory for this project'"),
        project: z.string().optional().describe("Optional project ID"),
      },
    },
    ({ instruction, project }) => ({
      messages: [
        {
          role: "user",
          content: {
            type: "text",
            text: [
              "Use the personal-agent-memory MCP tools to handle this request:",
              instruction?.trim() || "Show me the list of all stored memories.",
              project ? `Scope to project: ${project}` : "",
              "Available tools: search_memory (empty query lists all), list_project_memories, remember_fact, update_memory, forget_memory, search_conversation_history.",
              "If you modify memory, include the highlighted MCP change notice at the end of your chat reply.",
            ]
              .filter(Boolean)
              .join("\n"),
          },
        },
      ],
    }),
  );

  server.registerPrompt(
    "list-memories",
    {
      title: "List Memories",
      description: "Show the list of stored memories (optionally filtered by project ID).",
      argsSchema: {
        project: z.string().optional().describe("Optional project ID"),
      },
    },
    ({ project }) => ({
      messages: [
        {
          role: "user",
          content: {
            type: "text",
            text: project
              ? `Call list_project_memories with project="${project}" and present the memories clearly with their IDs, summaries, and sensitivity.`
              : `Call search_memory with query="" to list all stored memories and present them clearly with their IDs, projectId, summaries, and sensitivity.`,
          },
        },
      ],
    }),
  );

  server.registerPrompt(
    "generate-project-memory",
    {
      title: "Generate Project Memory",
      description: "Analyze a project and save durable architecture, stack, and workflow memories.",
      argsSchema: {
        project: z.string().optional().describe("Project ID or name (defaults to current workspace)"),
      },
    },
    ({ project }) => ({
      messages: [
        {
          role: "user",
          content: {
            type: "text",
            text: [
              `Generate durable project memories${project ? ` for project "${project}"` : " for the current workspace"}.`,
              "1. Inspect the project (using index_project / get_project_overview if available, or workspace files).",
              "2. Summarize key facts: tech stack, architecture, build/test commands, and conventions.",
              "3. Store each confirmed fact using remember_fact with the appropriate project ID (never store secrets).",
              "4. Include the highlighted MCP change notice at the end of your chat reply.",
            ].join("\n"),
          },
        },
      ],
    }),
  );

  return server;
}

export async function startMemoryMcpStdio(deps: MemoryMcpDeps): Promise<void> {
  const server = createMemoryMcpServer(deps);
  const transport = new StdioServerTransport();
  await server.connect(transport);
}
