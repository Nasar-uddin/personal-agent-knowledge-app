import crypto from "node:crypto";
import type { DbConnection } from "../db/connection.js";
import { chunkText } from "./chunker.js";
import type {
  ChromaCollectionName,
  EmbeddingStatus,
  Memory,
  MemoryChunk,
  MemorySearchFilters,
  MemorySearchResult,
  MemoryStore,
  RememberInput,
  Sensitivity,
  SourceType,
  VectorStore,
} from "./types.js";

interface MemoryRow {
  id: string;
  content: string;
  summary: string;
  source_type: SourceType;
  source_id: string;
  project_id: string | null;
  sensitivity: Sensitivity;
  expires_at: string | null;
  confidence: number;
  embedding_status: EmbeddingStatus;
  collection_name: ChromaCollectionName;
  deleted_at: string | null;
  created_at: string;
  updated_at: string;
}

const SENSITIVITY_RANK: Record<Sensitivity, number> = {
  normal: 1,
  private: 2,
  secret: 3,
};

function allowedSensitivities(maxSensitivity: Sensitivity = "private"): Sensitivity[] {
  const maxRank = SENSITIVITY_RANK[maxSensitivity];
  return (Object.keys(SENSITIVITY_RANK) as Sensitivity[]).filter(
    (s) => SENSITIVITY_RANK[s] <= maxRank,
  );
}

function defaultCollectionForSource(sourceType: SourceType): ChromaCollectionName {
  switch (sourceType) {
    case "chat":
      return "chat_knowledge";
    case "code":
      return "code";
    case "document":
    case "web":
      return "documentation";
    case "note":
    default:
      return "personal_notes";
  }
}

function rowToMemory(row: MemoryRow): Memory {
  return {
    id: row.id,
    content: row.content,
    summary: row.summary,
    sourceType: row.source_type,
    sourceId: row.source_id,
    projectId: row.project_id ?? undefined,
    sensitivity: row.sensitivity,
    expiresAt: row.expires_at ?? undefined,
    confidence: row.confidence,
    embeddingStatus: row.embedding_status,
    collectionName: row.collection_name,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function buildSummary(content: string, provided?: string): string {
  if (provided && provided.trim()) return provided.trim();
  const clean = content.replace(/\s+/g, " ").trim();
  return clean.length <= 180 ? clean : `${clean.slice(0, 177)}...`;
}

function scoreLexicalMatch(query: string, text: string): number {
  const terms = query
    .toLowerCase()
    .split(/\s+/)
    .map((t) => t.replace(/[^\w-]/g, ""))
    .filter((t) => t.length >= 2);
  if (terms.length === 0) return 0.1;

  const lower = text.toLowerCase();
  let hits = 0;
  for (const term of terms) {
    if (lower.includes(term)) hits++;
  }
  if (lower.includes(query.toLowerCase())) {
    hits += 1;
  }
  return Math.min(1, hits / (terms.length + 1));
}

export class SqliteMemoryStore implements MemoryStore {
  constructor(
    private readonly db: DbConnection,
    private readonly vectorStore: VectorStore,
  ) {}

  async remember(input: RememberInput): Promise<Memory> {
    const now = new Date().toISOString();
    const id = crypto.randomUUID();
    const sourceType: SourceType = input.sourceType ?? "note";
    const sensitivity: Sensitivity = input.sensitivity ?? "normal";
    const collectionName: ChromaCollectionName =
      input.collectionName ?? defaultCollectionForSource(sourceType);
    const sourceId = input.sourceId ?? `manual:${id}`;
    const summary = buildSummary(input.content, input.summary);
    const confidence = input.confidence ?? 1.0;

    // Ensure source record exists
    const existingSource = this.db
      .prepare("SELECT id FROM sources WHERE id = ?")
      .get(sourceId) as { id: string } | undefined;

    if (!existingSource) {
      const contentHash = crypto.createHash("sha256").update(input.content).digest("hex");
      this.db
        .prepare(
          `INSERT INTO sources (id, source_type, title, uri, content_hash, project_id, sensitivity, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          sourceId,
          sourceType,
          input.sourceTitle ?? null,
          input.sourceUri ?? null,
          contentHash,
          input.projectId ?? null,
          sensitivity,
          now,
          now,
        );
    }

    const textChunks = chunkText(input.content);
    const chunks: MemoryChunk[] = textChunks.map((c) => ({
      id: `${id}:${c.index}`,
      memoryId: id,
      collectionName,
      chunkIndex: c.index,
      content: c.content,
      metadata: {
        memoryId: id,
        sourceType,
        projectId: input.projectId,
        sensitivity,
        createdAt: now,
        chunkIndex: c.index,
        filePath: input.filePath,
      },
    }));

    const insertTx = this.db.transaction(() => {
      this.db
        .prepare(
          `INSERT INTO memories (
             id, content, summary, source_type, source_id, project_id, sensitivity,
             expires_at, confidence, embedding_status, collection_name, created_at, updated_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?, ?)`,
        )
        .run(
          id,
          input.content,
          summary,
          sourceType,
          sourceId,
          input.projectId ?? null,
          sensitivity,
          input.expiresAt ?? null,
          confidence,
          collectionName,
          now,
          now,
        );

      const insertChunk = this.db.prepare(
        `INSERT INTO memory_chunks (id, memory_id, collection_name, chunk_index, content, metadata_json, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      );
      for (const chunk of chunks) {
        insertChunk.run(
          chunk.id,
          chunk.memoryId,
          chunk.collectionName,
          chunk.chunkIndex,
          chunk.content,
          JSON.stringify(chunk.metadata),
          now,
        );
      }
    });
    insertTx();

    let embeddingStatus: EmbeddingStatus = "pending";
    try {
      if (await this.vectorStore.isAvailable()) {
        await this.vectorStore.upsertChunks(collectionName, chunks);
        embeddingStatus = "completed";
      }
    } catch {
      embeddingStatus = "failed";
    }

    if (embeddingStatus !== "pending") {
      this.db
        .prepare("UPDATE memories SET embedding_status = ? WHERE id = ?")
        .run(embeddingStatus, id);
    }

    const row = this.db.prepare("SELECT * FROM memories WHERE id = ?").get(id) as MemoryRow;
    return rowToMemory(row);
  }

  async search(query: string, filters: MemorySearchFilters = {}): Promise<MemorySearchResult[]> {
    const limit = filters.limit ?? 10;
    const allowed = allowedSensitivities(filters.maxSensitivity ?? "private");
    const now = new Date().toISOString();
    const trimmedQuery = query.trim();

    if (!trimmedQuery) {
      const placeholders = allowed.map(() => "?").join(", ");
      const conditions = [
        "m.deleted_at IS NULL",
        "(m.expires_at IS NULL OR m.expires_at > ?)",
        `m.sensitivity IN (${placeholders})`,
      ];
      const params: unknown[] = [now, ...allowed];

      if (filters.projectId) {
        conditions.push("m.project_id = ?");
        params.push(filters.projectId);
      }
      if (filters.sourceType) {
        conditions.push("m.source_type = ?");
        params.push(filters.sourceType);
      }
      if (filters.collectionName) {
        conditions.push("m.collection_name = ?");
        params.push(filters.collectionName);
      }

      const rows = this.db
        .prepare(
          `SELECT m.*, s.title AS source_title, s.uri AS source_uri
           FROM memories m
           LEFT JOIN sources s ON s.id = m.source_id
           WHERE ${conditions.join(" AND ")}
           ORDER BY m.updated_at DESC
           LIMIT ?`,
        )
        .all(...params, limit) as Array<
        MemoryRow & { source_title: string | null; source_uri: string | null }
      >;

      return rows.map((row) => ({
        memory: rowToMemory(row),
        matchedChunk: row.content,
        score: 1,
        citation: {
          sourceId: row.source_id,
          sourceType: row.source_type,
          title: row.source_title ?? undefined,
          uri: row.source_uri ?? undefined,
        },
      }));
    }

    // 1. Try vector search if available
    const vectorHits = await this.vectorStore.query(
      filters.collectionName,
      trimmedQuery,
      filters,
      limit * 2,
    );

    const resultsByMemory = new Map<string, MemorySearchResult>();

    if (vectorHits.length > 0) {
      for (const hit of vectorHits) {
        if (!hit.memoryId || resultsByMemory.has(hit.memoryId)) continue;
        const row = this.db
          .prepare(
            `SELECT m.*, s.title AS source_title, s.uri AS source_uri
             FROM memories m
             LEFT JOIN sources s ON s.id = m.source_id
             WHERE m.id = ? AND m.deleted_at IS NULL
               AND (m.expires_at IS NULL OR m.expires_at > ?)`,
          )
          .get(hit.memoryId, now) as
          | (MemoryRow & { source_title: string | null; source_uri: string | null })
          | undefined;

        if (!row) continue;
        if (!allowed.includes(row.sensitivity)) continue;
        if (filters.projectId && row.project_id !== filters.projectId) continue;
        if (filters.sourceType && row.source_type !== filters.sourceType) continue;

        resultsByMemory.set(row.id, {
          memory: rowToMemory(row),
          matchedChunk: hit.content,
          score: hit.score,
          citation: {
            sourceId: row.source_id,
            sourceType: row.source_type,
            title: row.source_title ?? undefined,
            uri: row.source_uri ?? undefined,
            chunkIndex: hit.chunkIndex,
          },
        });
      }
    }

    // 2. Fallback / supplement with SQLite lexical search across chunks
    if (resultsByMemory.size < limit) {
      const placeholders = allowed.map(() => "?").join(", ");
      const conditions = [
        "m.deleted_at IS NULL",
        "(m.expires_at IS NULL OR m.expires_at > ?)",
        `m.sensitivity IN (${placeholders})`,
      ];
      const params: unknown[] = [now, ...allowed];

      if (filters.projectId) {
        conditions.push("m.project_id = ?");
        params.push(filters.projectId);
      }
      if (filters.sourceType) {
        conditions.push("m.source_type = ?");
        params.push(filters.sourceType);
      }
      if (filters.collectionName) {
        conditions.push("m.collection_name = ?");
        params.push(filters.collectionName);
      }

      const terms = query
        .trim()
        .split(/\s+/)
        .map((t) => t.replace(/[^\w-]/g, ""))
        .filter((t) => t.length >= 2);

      if (terms.length > 0) {
        const termClauses = terms.map(() => "(mc.content LIKE ? OR m.summary LIKE ?)");
        conditions.push(`(${termClauses.join(" OR ")})`);
        for (const t of terms) {
          params.push(`%${t}%`, `%${t}%`);
        }
      }

      const rows = this.db
        .prepare(
          `SELECT m.*, mc.content AS chunk_content, mc.chunk_index, s.title AS source_title, s.uri AS source_uri
           FROM memory_chunks mc
           JOIN memories m ON m.id = mc.memory_id
           LEFT JOIN sources s ON s.id = m.source_id
           WHERE ${conditions.join(" AND ")}
           ORDER BY m.updated_at DESC
           LIMIT ?`,
        )
        .all(...params, limit * 3) as Array<
        MemoryRow & {
          chunk_content: string;
          chunk_index: number;
          source_title: string | null;
          source_uri: string | null;
        }
      >;

      for (const row of rows) {
        if (resultsByMemory.has(row.id)) continue;
        const score = scoreLexicalMatch(query, row.chunk_content);
        resultsByMemory.set(row.id, {
          memory: rowToMemory(row),
          matchedChunk: row.chunk_content,
          score,
          citation: {
            sourceId: row.source_id,
            sourceType: row.source_type,
            title: row.source_title ?? undefined,
            uri: row.source_uri ?? undefined,
            chunkIndex: row.chunk_index,
          },
        });
      }
    }

    return Array.from(resultsByMemory.values())
      .sort((a, b) => b.score - a.score)
      .slice(0, limit);
  }

  async getById(id: string): Promise<Memory | null> {
    const row = this.db
      .prepare("SELECT * FROM memories WHERE id = ? AND deleted_at IS NULL")
      .get(id) as MemoryRow | undefined;
    return row ? rowToMemory(row) : null;
  }

  async update(id: string, content: string, summary?: string): Promise<Memory | null> {
    const existing = await this.getById(id);
    if (!existing) return null;

    const now = new Date().toISOString();
    const newSummary = buildSummary(content, summary);
    const textChunks = chunkText(content);
    const chunks: MemoryChunk[] = textChunks.map((c) => ({
      id: `${id}:${c.index}`,
      memoryId: id,
      collectionName: existing.collectionName,
      chunkIndex: c.index,
      content: c.content,
      metadata: {
        memoryId: id,
        sourceType: existing.sourceType,
        projectId: existing.projectId,
        sensitivity: existing.sensitivity,
        createdAt: existing.createdAt,
        chunkIndex: c.index,
      },
    }));

    const updateTx = this.db.transaction(() => {
      this.db
        .prepare("UPDATE memories SET content = ?, summary = ?, updated_at = ? WHERE id = ?")
        .run(content, newSummary, now, id);
      this.db.prepare("DELETE FROM memory_chunks WHERE memory_id = ?").run(id);
      const insertChunk = this.db.prepare(
        `INSERT INTO memory_chunks (id, memory_id, collection_name, chunk_index, content, metadata_json, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      );
      for (const chunk of chunks) {
        insertChunk.run(
          chunk.id,
          chunk.memoryId,
          chunk.collectionName,
          chunk.chunkIndex,
          chunk.content,
          JSON.stringify(chunk.metadata),
          now,
        );
      }
    });
    updateTx();

    if (await this.vectorStore.isAvailable()) {
      await this.vectorStore.deleteByMemoryId(existing.collectionName, id);
      await this.vectorStore.upsertChunks(existing.collectionName, chunks);
    }

    return this.getById(id);
  }

  async forget(id: string): Promise<boolean> {
    const existing = await this.getById(id);
    if (!existing) return false;

    const now = new Date().toISOString();
    const tx = this.db.transaction(() => {
      this.db.prepare("UPDATE memories SET deleted_at = ?, updated_at = ? WHERE id = ?").run(now, now, id);
      this.db.prepare("DELETE FROM memory_chunks WHERE memory_id = ?").run(id);
    });
    tx();

    await this.vectorStore.deleteByMemoryId(existing.collectionName, id);
    return true;
  }

  async listByProject(projectId: string, maxSensitivity: Sensitivity = "private"): Promise<Memory[]> {
    const allowed = allowedSensitivities(maxSensitivity);
    const placeholders = allowed.map(() => "?").join(", ");
    const rows = this.db
      .prepare(
        `SELECT * FROM memories
         WHERE project_id = ? AND deleted_at IS NULL AND sensitivity IN (${placeholders})
         ORDER BY updated_at DESC`,
      )
      .all(projectId, ...allowed) as MemoryRow[];
    return rows.map(rowToMemory);
  }

  listProjectIds(maxSensitivity: Sensitivity = "private"): Array<{ projectId: string; count: number }> {
    const allowed = allowedSensitivities(maxSensitivity);
    const placeholders = allowed.map(() => "?").join(", ");
    const now = new Date().toISOString();
    return this.db
      .prepare(
        `SELECT project_id AS projectId, COUNT(*) AS count
         FROM memories
         WHERE deleted_at IS NULL
           AND (expires_at IS NULL OR expires_at > ?)
           AND sensitivity IN (${placeholders})
           AND project_id IS NOT NULL
           AND project_id != ''
         GROUP BY project_id
         ORDER BY count DESC, project_id ASC`,
      )
      .all(now, ...allowed) as Array<{ projectId: string; count: number }>;
  }
}
