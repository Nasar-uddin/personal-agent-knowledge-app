import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { loadConfig } from "../src/config/index.js";
import { AuditLogger } from "../src/db/audit.js";
import { openDatabase, type DbConnection } from "../src/db/connection.js";
import { runMigrations } from "../src/db/migrator.js";
import { createGatewayServer } from "../src/gateway/server.js";
import { formatMcpChangeNotice } from "../src/mcp/changeNotice.js";
import { AutoVectorStore, NullVectorStore } from "../src/memory/chromaStore.js";
import { SqliteMemoryStore } from "../src/memory/sqliteMemoryStore.js";

describe("Phase 1: Foundation", () => {
  let db: DbConnection;
  let memoryStore: SqliteMemoryStore;
  let audit: AuditLogger;

  beforeEach(() => {
    db = openDatabase(":memory:");
    const res = runMigrations(db);
    expect(res.applied).toContain("001_initial.sql");
    memoryStore = new SqliteMemoryStore(db, new NullVectorStore());
    audit = new AuditLogger(db);
  });

  afterEach(() => {
    db.close();
  });

  it("runs migrations idempotently", () => {
    const second = runMigrations(db);
    expect(second.applied).toHaveLength(0);
    expect(second.skipped).toContain("001_initial.sql");
  });

  it("remembers, searches, updates, and forgets memories with project and sensitivity filtering", async () => {
    const m1 = await memoryStore.remember({
      content: "Graphini uses Vitest as its primary test runner.",
      projectId: "graphini",
      sensitivity: "normal",
    });

    await memoryStore.remember({
      content: "My private medical appointment is on Friday.",
      projectId: "personal",
      sensitivity: "private",
    });

    const normalOnly = await memoryStore.search("Vitest", {
      projectId: "graphini",
      maxSensitivity: "normal",
    });
    expect(normalOnly).toHaveLength(1);
    expect(normalOnly[0].memory.id).toBe(m1.id);

    const privateSearchBlocked = await memoryStore.search("medical", {
      maxSensitivity: "normal",
    });
    expect(privateSearchBlocked).toHaveLength(0);

    const privateSearchAllowed = await memoryStore.search("medical", {
      maxSensitivity: "private",
    });
    expect(privateSearchAllowed).toHaveLength(1);

    const updated = await memoryStore.update(m1.id, "Graphini uses Vitest 3 as its test runner.");
    expect(updated?.content).toContain("Vitest 3");

    const listed = await memoryStore.listByProject("graphini");
    expect(listed).toHaveLength(1);

    const forgotten = await memoryStore.forget(m1.id);
    expect(forgotten).toBe(true);

    const afterForget = await memoryStore.search("Vitest", { projectId: "graphini" });
    expect(afterForget).toHaveLength(0);
  });

  it("redacts sensitive fields in audit logs", () => {
    audit.log({
      actor: "test",
      action: "gateway.auth",
      decision: "allowed",
      details: { token: "super-secret-token", note: "ok" },
    });

    const events = audit.listRecent(5);
    expect(events).toHaveLength(1);
    expect(events[0].details_json).toContain("[REDACTED]");
    expect(events[0].details_json).not.toContain("super-secret-token");
  });

  it("enforces bearer auth and serves memory CRUD on Fastify Gateway", async () => {
    const config = loadConfig({
      dbPath: ":memory:",
      bearerToken: "test-bearer-token-123456",
      chromaEnabled: false,
    });
    const app = createGatewayServer({
      config,
      db,
      memoryStore,
      vectorStore: new NullVectorStore(),
      audit,
    });

    const ui = await app.inject({ method: "GET", url: "/" });
    expect(ui.statusCode).toBe(200);
    expect(ui.headers["content-type"]).toContain("text/html");
    expect(ui.body).toContain("Graphini Personal Agent");

    const health = await app.inject({ method: "GET", url: "/health" });
    expect(health.statusCode).toBe(200);
    expect(health.json().status).toBe("ok");

    const unauth = await app.inject({
      method: "POST",
      url: "/memories",
      payload: { content: "Unauthorized test" },
    });
    expect(unauth.statusCode).toBe(401);

    const created = await app.inject({
      method: "POST",
      url: "/memories",
      headers: { authorization: `Bearer ${config.bearerToken}` },
      payload: { content: "Fastify gateway listens on 127.0.0.1", projectId: "graphini" },
    });
    expect(created.statusCode).toBe(201);
    const createdBody = created.json();

    const search = await app.inject({
      method: "GET",
      url: "/memories/search?q=Fastify&projectId=graphini",
      headers: { authorization: `Bearer ${config.bearerToken}` },
    });
    expect(search.statusCode).toBe(200);
    expect(search.json().results).toHaveLength(1);

    const listAll = await app.inject({
      method: "GET",
      url: "/memories/search",
      headers: { authorization: `Bearer ${config.bearerToken}` },
    });
    expect(listAll.statusCode).toBe(200);
    expect(listAll.json().results).toHaveLength(1);

    const projectsRes = await app.inject({
      method: "GET",
      url: "/memories/projects",
      headers: { authorization: `Bearer ${config.bearerToken}` },
    });
    expect(projectsRes.statusCode).toBe(200);
    expect(projectsRes.json().projects).toEqual([{ projectId: "graphini", count: 1 }]);

    const del = await app.inject({
      method: "DELETE",
      url: `/memories/${createdBody.id}`,
      headers: { authorization: `Bearer ${config.bearerToken}` },
    });
    expect(del.statusCode).toBe(200);

    await app.close();
  });

  it("runs EmbeddedVectorStore automatically via AutoVectorStore without external Chroma", async () => {
    const tmpChroma = fs.mkdtempSync(path.join(os.tmpdir(), "graphini-vec-"));
    try {
      const autoVec = new AutoVectorStore("http://127.0.0.1:59999", true, tmpChroma);
      expect(await autoVec.getMode()).toBe("embedded");

      const store = new SqliteMemoryStore(db, autoVec);
      const mem = await store.remember({
        content: "PostgreSQL pgvector can be swapped in via MemoryStore.",
        projectId: "graphini",
      });
      expect(mem.embeddingStatus).toBe("completed");

      const hits = await store.search("pgvector database", { projectId: "graphini" });
      expect(hits).toHaveLength(1);
      expect(hits[0].memory.id).toBe(mem.id);
      expect(fs.existsSync(path.join(tmpChroma, "embedded-vectors.json"))).toBe(true);
    } finally {
      fs.rmSync(tmpChroma, { recursive: true, force: true });
    }
  });

  it("formats highlighted MCP change notices for chat visibility", () => {
    const notice = formatMcpChangeNotice({
      server: "personal-agent-memory",
      action: "remembered",
      targetId: "mem-123",
      project: "graphini",
      summary: "Added MCP change notice",
    });

    expect(notice).toContain("> [!NOTE]");
    expect(notice).toContain("MCP Change (`personal-agent-memory`)");
    expect(notice).toContain("remembered `mem-123`");
    expect(notice).toContain("project `graphini`");
    expect(notice).toContain("Added MCP change notice");
  });
});
