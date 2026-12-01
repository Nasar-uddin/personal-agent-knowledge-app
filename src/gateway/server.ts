import Fastify, { type FastifyInstance } from "fastify";
import { z } from "zod";
import type { AppConfig } from "../config/index.js";
import type { AuditLogger } from "../db/audit.js";
import type { DbConnection } from "../db/connection.js";
import { ChatIngestor, parseChatExportFile } from "../memory/ingestors/chatIngestor.js";
import { DocumentIngestor } from "../memory/ingestors/documentIngestor.js";
import type { MemoryStore, Sensitivity, SourceType, VectorStore } from "../memory/types.js";
import { ProjectIndexer } from "../projects/indexer.js";
import { renderDashboardHtml } from "./dashboard.js";

export interface GatewayDeps {
  config: AppConfig;
  db: DbConnection;
  memoryStore: MemoryStore;
  vectorStore: VectorStore;
  audit: AuditLogger;
}

export function createGatewayServer(deps: GatewayDeps): FastifyInstance {
  const app = Fastify({ logger: false });
  const docIngestor = new DocumentIngestor(deps.db, deps.memoryStore);
  const chatIngestor = new ChatIngestor(deps.db, deps.memoryStore);
  const projectIndexer = new ProjectIndexer(deps.db, deps.memoryStore);

  // Local bearer token authentication (skip /health and static web UI shell)
  app.addHook("onRequest", async (request, reply) => {
    const pathname = request.url.split("?")[0];
    if (pathname === "/health" || pathname === "/" || pathname === "/ui") return;
    const authHeader = request.headers.authorization;
    const expected = `Bearer ${deps.config.bearerToken}`;
    if (authHeader !== expected) {
      deps.audit.log({
        actor: request.ip,
        action: "gateway.auth",
        resource: request.url,
        decision: "denied",
      });
      return reply.code(401).send({ error: "Unauthorized" });
    }
  });

  app.get("/", async (_request, reply) => {
    return reply.type("text/html; charset=utf-8").send(renderDashboardHtml());
  });

  app.get("/ui", async (_request, reply) => {
    return reply.type("text/html; charset=utf-8").send(renderDashboardHtml());
  });

  app.get("/health", async () => {
    const chromaAvailable = await deps.vectorStore.isAvailable();
    const vectorMode =
      "getMode" in deps.vectorStore && typeof deps.vectorStore.getMode === "function"
        ? await (deps.vectorStore as { getMode: () => Promise<string> }).getMode()
        : chromaAvailable
          ? "chroma-http"
          : "sqlite-only";
    return {
      status: "ok",
      chromaAvailable,
      vectorMode,
      host: deps.config.gatewayHost,
      port: deps.config.gatewayPort,
    };
  });

  app.post("/memories", async (request, reply) => {
    const schema = z.object({
      content: z.string().min(1),
      summary: z.string().optional(),
      projectId: z.string().optional(),
      sensitivity: z.enum(["normal", "private", "secret"]).default("normal"),
      sourceType: z.enum(["chat", "note", "document", "code", "web"]).default("note"),
    });
    const parsed = schema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: parsed.error.flatten() });
    }
    if (parsed.data.sensitivity === "secret") {
      return reply
        .code(403)
        .send({ error: "Secrets must not be stored in SQLite/Chroma memory." });
    }

    const memory = await deps.memoryStore.remember(parsed.data);
    deps.audit.log({
      actor: "gateway-http",
      action: "memory.remember",
      resource: memory.id,
      sensitivity: memory.sensitivity,
      decision: "allowed",
    });
    return reply.code(201).send(memory);
  });

  app.get("/memories/search", async (request, reply) => {
    const schema = z.object({
      q: z.string().optional().default(""),
      projectId: z.string().optional(),
      sourceType: z.enum(["chat", "note", "document", "code", "web"]).optional(),
      maxSensitivity: z.enum(["normal", "private", "secret"]).default("private"),
      limit: z.coerce.number().int().min(1).max(100).default(50),
    });
    const parsed = schema.safeParse(request.query);
    if (!parsed.success) {
      return reply.code(400).send({ error: parsed.error.flatten() });
    }

    const results = await deps.memoryStore.search(parsed.data.q, {
      projectId: parsed.data.projectId,
      sourceType: parsed.data.sourceType as SourceType | undefined,
      maxSensitivity: parsed.data.maxSensitivity as Sensitivity,
      limit: parsed.data.limit,
    });
    deps.audit.log({
      actor: "gateway-http",
      action: "memory.search",
      resource: parsed.data.projectId ?? "all",
      decision: "allowed",
      details: { resultCount: results.length },
    });
    return { results };
  });

  app.patch("/memories/:id", async (request, reply) => {
    const { id } = request.params as { id: string };
    const schema = z.object({
      content: z.string().min(1),
      summary: z.string().optional(),
    });
    const parsed = schema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: parsed.error.flatten() });
    }

    const updated = await deps.memoryStore.update(id, parsed.data.content, parsed.data.summary);
    if (!updated) return reply.code(404).send({ error: "Memory not found" });

    deps.audit.log({
      actor: "gateway-http",
      action: "memory.update",
      resource: id,
      decision: "allowed",
    });
    return updated;
  });

  app.delete("/memories/:id", async (request, reply) => {
    const { id } = request.params as { id: string };
    const removed = await deps.memoryStore.forget(id);
    if (!removed) return reply.code(404).send({ error: "Memory not found" });

    deps.audit.log({
      actor: "gateway-http",
      action: "memory.forget",
      resource: id,
      decision: "allowed",
    });
    return { deleted: true, id };
  });

  app.get("/memories/projects", async (request) => {
    const maxSensitivity = ((request.query as { maxSensitivity?: Sensitivity }).maxSensitivity ??
      "private") as Sensitivity;
    return { projects: deps.memoryStore.listProjectIds(maxSensitivity) };
  });

  app.get("/memories/project/:projectId", async (request) => {
    const { projectId } = request.params as { projectId: string };
    const memories = await deps.memoryStore.listByProject(projectId);
    return { memories };
  });

  app.post("/ingest/file", async (request, reply) => {
    const schema = z.object({
      filePath: z.string().min(1),
      projectId: z.string().optional(),
      sensitivity: z.enum(["normal", "private"]).optional(),
    });
    const parsed = schema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: parsed.error.flatten() });
    }
    const res = await docIngestor.ingestFile(parsed.data.filePath, {
      projectId: parsed.data.projectId,
      sensitivity: parsed.data.sensitivity,
    });
    deps.audit.log({
      actor: "gateway-http",
      action: "ingest.file",
      resource: parsed.data.filePath,
      decision: res.warning ? "denied" : "allowed",
    });
    return res;
  });

  app.post("/ingest/url", async (request, reply) => {
    const schema = z.object({
      url: z.string().url(),
      projectId: z.string().optional(),
      sensitivity: z.enum(["normal", "private"]).optional(),
    });
    const parsed = schema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: parsed.error.flatten() });
    }
    const res = await docIngestor.ingestUrl(parsed.data.url, {
      projectId: parsed.data.projectId,
      sensitivity: parsed.data.sensitivity,
    });
    deps.audit.log({
      actor: "gateway-http",
      action: "ingest.url",
      resource: parsed.data.url,
      decision: res.warning ? "denied" : "allowed",
    });
    return res;
  });

  app.post("/ingest/chat", async (request, reply) => {
    const schema = z.object({
      filePath: z.string().optional(),
      title: z.string().optional(),
      projectId: z.string().optional(),
      messages: z
        .array(
          z.object({
            role: z.enum(["system", "user", "assistant", "tool"]),
            content: z.string(),
            createdAt: z.string().optional(),
          }),
        )
        .optional(),
    });
    const parsed = schema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: parsed.error.flatten() });
    }

    const input = parsed.data.filePath
      ? {
          ...parseChatExportFile(parsed.data.filePath),
          projectId: parsed.data.projectId,
          title: parsed.data.title,
        }
      : {
          title: parsed.data.title,
          projectId: parsed.data.projectId,
          messages: parsed.data.messages ?? [],
        };

    const res = await chatIngestor.importChat(input);
    deps.audit.log({
      actor: "gateway-http",
      action: "ingest.chat",
      resource: res.conversationId,
      decision: "allowed",
    });
    return res;
  });

  app.get("/conversations/search", async (request, reply) => {
    const schema = z.object({
      q: z.string().min(1),
      projectId: z.string().optional(),
      limit: z.coerce.number().int().min(1).max(50).default(15),
    });
    const parsed = schema.safeParse(request.query);
    if (!parsed.success) {
      return reply.code(400).send({ error: parsed.error.flatten() });
    }

    const conditions = ["m.content LIKE ?"];
    const params: unknown[] = [`%${parsed.data.q}%`];
    if (parsed.data.projectId) {
      conditions.push("c.project_id = ?");
      params.push(parsed.data.projectId);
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
      .all(...params, parsed.data.limit);

    return { results: rows };
  });

  app.post("/projects/index", async (request, reply) => {
    const schema = z.object({ path: z.string().min(1) });
    const parsed = schema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.flatten() });

    const res = await projectIndexer.indexProject(parsed.data.path);
    deps.audit.log({
      actor: "gateway-http",
      action: "project.index",
      resource: res.rootPath,
      decision: "allowed",
    });
    return res;
  });

  app.get("/projects/:project/overview", async (request, reply) => {
    const { project } = request.params as { project: string };
    const overview = projectIndexer.getProjectOverview(project);
    if (!overview) return reply.code(404).send({ error: "Project not found" });
    return overview;
  });

  app.get("/projects/search-code", async (request, reply) => {
    const schema = z.object({
      q: z.string().min(1),
      project: z.string().optional(),
      limit: z.coerce.number().int().min(1).max(30).default(10),
    });
    const parsed = schema.safeParse(request.query);
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.flatten() });

    const results = await projectIndexer.searchCode(
      parsed.data.q,
      parsed.data.project,
      parsed.data.limit,
    );
    return { results };
  });

  app.get("/projects/find-symbol", async (request, reply) => {
    const schema = z.object({
      symbol: z.string().min(1),
      project: z.string().optional(),
    });
    const parsed = schema.safeParse(request.query);
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.flatten() });
    return { matches: projectIndexer.findSymbol(parsed.data.symbol, parsed.data.project) };
  });

  app.get("/audit", async (request) => {
    const limit = Number((request.query as { limit?: string }).limit ?? 50);
    return { events: deps.audit.listRecent(Math.min(Math.max(limit, 1), 200)) };
  });

  return app;
}
