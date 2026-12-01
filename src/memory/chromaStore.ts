import { ChromaClient, type Collection } from "chromadb";
import { EmbeddedVectorStore } from "./embeddedVectorStore.js";
import type {
  ChromaCollectionName,
  MemoryChunk,
  MemorySearchFilters,
  VectorStore,
} from "./types.js";

export const ALL_CHROMA_COLLECTIONS: ChromaCollectionName[] = [
  "personal_notes",
  "chat_knowledge",
  "projects",
  "code",
  "documentation",
  "temporary_context",
];

export class ChromaVectorStore implements VectorStore {
  private readonly client: ChromaClient;
  private readonly enabled: boolean;
  private readonly collectionCache = new Map<ChromaCollectionName, Collection>();

  constructor(chromaUrl: string, enabled = true) {
    this.enabled = enabled;
    this.client = new ChromaClient({ path: chromaUrl });
  }

  async isAvailable(): Promise<boolean> {
    if (!this.enabled) return false;
    try {
      await this.client.heartbeat();
      return true;
    } catch {
      return false;
    }
  }

  private async getCollection(name: ChromaCollectionName): Promise<Collection> {
    const cached = this.collectionCache.get(name);
    if (cached) return cached;
    const col = await this.client.getOrCreateCollection({ name });
    this.collectionCache.set(name, col);
    return col;
  }

  async upsertChunks(collectionName: ChromaCollectionName, chunks: MemoryChunk[]): Promise<void> {
    if (!this.enabled || chunks.length === 0) return;
    const col = await this.getCollection(collectionName);
    await col.upsert({
      ids: chunks.map((c) => c.id),
      documents: chunks.map((c) => c.content),
      metadatas: chunks.map((c) => ({
        memoryId: c.metadata.memoryId,
        sourceType: c.metadata.sourceType,
        projectId: c.metadata.projectId ?? "",
        sensitivity: c.metadata.sensitivity,
        createdAt: c.metadata.createdAt,
        chunkIndex: c.metadata.chunkIndex,
        filePath: c.metadata.filePath ?? "",
      })),
    });
  }

  async deleteByMemoryId(collectionName: ChromaCollectionName, memoryId: string): Promise<void> {
    if (!this.enabled) return;
    try {
      const col = await this.getCollection(collectionName);
      await col.delete({ where: { memoryId } });
    } catch {
      // Ignore if Chroma is offline or collection doesn't exist yet
    }
  }

  async query(
    collectionName: ChromaCollectionName | undefined,
    queryText: string,
    filters: MemorySearchFilters,
    limit: number,
  ): Promise<Array<{ chunkId: string; memoryId: string; content: string; chunkIndex: number; score: number }>> {
    if (!(await this.isAvailable())) return [];

    const targets = collectionName ? [collectionName] : ALL_CHROMA_COLLECTIONS;
    const where: Record<string, unknown> = {};
    if (filters.projectId) {
      where.projectId = filters.projectId;
    }
    if (filters.sourceType) {
      where.sourceType = filters.sourceType;
    }

    const results: Array<{
      chunkId: string;
      memoryId: string;
      content: string;
      chunkIndex: number;
      score: number;
    }> = [];

    for (const target of targets) {
      try {
        const col = await this.getCollection(target);
        const count = await col.count();
        if (count === 0) continue;

        const res = await col.query({
          queryTexts: [queryText],
          nResults: Math.min(limit, count),
          where: Object.keys(where).length > 0 ? (where as never) : undefined,
        });

        const ids = res.ids[0] ?? [];
        const docs = res.documents[0] ?? [];
        const metas = res.metadatas[0] ?? [];
        const distances = res.distances?.[0] ?? [];

        for (let i = 0; i < ids.length; i++) {
          const meta = (metas[i] ?? {}) as Record<string, unknown>;
          const dist = distances[i] ?? 0.5;
          results.push({
            chunkId: ids[i],
            memoryId: String(meta.memoryId ?? ""),
            content: String(docs[i] ?? ""),
            chunkIndex: Number(meta.chunkIndex ?? 0),
            score: Math.max(0, 1 - dist),
          });
        }
      } catch {
        // Skip failing collection
      }
    }

    return results.sort((a, b) => b.score - a.score).slice(0, limit);
  }
}

export class NullVectorStore implements VectorStore {
  async isAvailable(): Promise<boolean> {
    return false;
  }
  async upsertChunks(): Promise<void> {}
  async deleteByMemoryId(): Promise<void> {}
  async query(): Promise<[]> {
    return [];
  }
}

/**
 * Uses external Chroma server if reachable, otherwise runs EmbeddedVectorStore
 * automatically in-process with zero separate installation.
 */
export class AutoVectorStore implements VectorStore {
  private readonly chroma: ChromaVectorStore;
  private readonly embedded: EmbeddedVectorStore;

  constructor(chromaUrl: string, chromaEnabled = true, chromaDir?: string) {
    this.chroma = new ChromaVectorStore(chromaUrl, chromaEnabled);
    this.embedded = new EmbeddedVectorStore(chromaDir);
  }

  async getMode(): Promise<"chroma-http" | "embedded"> {
    return (await this.chroma.isAvailable()) ? "chroma-http" : "embedded";
  }

  async isAvailable(): Promise<boolean> {
    return true;
  }

  async upsertChunks(collection: ChromaCollectionName, chunks: MemoryChunk[]): Promise<void> {
    if (await this.chroma.isAvailable()) {
      await this.chroma.upsertChunks(collection, chunks);
    } else {
      await this.embedded.upsertChunks(collection, chunks);
    }
  }

  async deleteByMemoryId(collection: ChromaCollectionName, memoryId: string): Promise<void> {
    if (await this.chroma.isAvailable()) {
      await this.chroma.deleteByMemoryId(collection, memoryId);
    }
    await this.embedded.deleteByMemoryId(collection, memoryId);
  }

  async query(
    collection: ChromaCollectionName | undefined,
    queryText: string,
    filters: MemorySearchFilters,
    limit: number,
  ) {
    if (await this.chroma.isAvailable()) {
      return this.chroma.query(collection, queryText, filters, limit);
    }
    return this.embedded.query(collection, queryText, filters, limit);
  }
}
