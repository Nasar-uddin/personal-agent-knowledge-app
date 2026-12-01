import fs from "node:fs";
import path from "node:path";
import type {
  ChromaCollectionName,
  MemoryChunk,
  MemorySearchFilters,
  VectorStore,
} from "./types.js";

interface StoredVectorRecord {
  chunkId: string;
  memoryId: string;
  collectionName: ChromaCollectionName;
  sourceType: string;
  projectId: string;
  sensitivity: string;
  chunkIndex: number;
  content: string;
  vector: Record<string, number>;
}

const VECTOR_DIMENSIONS_STOPWORDS = new Set([
  "the", "a", "an", "and", "or", "but", "in", "on", "at", "to", "for", "of", "with", "is", "are", "was", "were", "be", "this", "that", "it",
]);

/**
 * Builds a sparse normalized TF + character-trigram vector for cosine similarity.
 * Runs 100% in-process in Node.js with zero external services required.
 */
function embedText(text: string): Record<string, number> {
  const vec: Record<string, number> = {};
  const clean = text.toLowerCase().replace(/[^a-z0-9_\-\s]/g, " ");
  const tokens = clean.split(/\s+/).filter((t) => t.length >= 2 && !VECTOR_DIMENSIONS_STOPWORDS.has(t));

  for (const tok of tokens) {
    vec[`w:${tok}`] = (vec[`w:${tok}`] ?? 0) + 1.5;
    if (tok.length >= 3) {
      for (let i = 0; i <= tok.length - 3; i++) {
        const tri = `c:${tok.slice(i, i + 3)}`;
        vec[tri] = (vec[tri] ?? 0) + 0.5;
      }
    }
  }

  let normSq = 0;
  for (const val of Object.values(vec)) {
    normSq += val * val;
  }
  const norm = Math.sqrt(normSq);
  if (norm > 0) {
    for (const k of Object.keys(vec)) {
      vec[k] /= norm;
    }
  }
  return vec;
}

function cosineSimilarity(a: Record<string, number>, b: Record<string, number>): number {
  let dot = 0;
  for (const [k, v] of Object.entries(a)) {
    const bv = b[k];
    if (bv !== undefined) {
      dot += v * bv;
    }
  }
  return Math.max(0, Math.min(1, dot));
}

export class EmbeddedVectorStore implements VectorStore {
  private readonly storePath: string;
  private records = new Map<string, StoredVectorRecord>();
  private loaded = false;

  constructor(chromaDir = path.resolve(process.cwd(), "chroma")) {
    this.storePath = path.join(chromaDir, "embedded-vectors.json");
  }

  private ensureLoaded(): void {
    if (this.loaded) return;
    this.loaded = true;
    if (fs.existsSync(this.storePath)) {
      try {
        const raw = JSON.parse(fs.readFileSync(this.storePath, "utf-8")) as StoredVectorRecord[];
        for (const rec of raw) {
          this.records.set(rec.chunkId, rec);
        }
      } catch {
        this.records.clear();
      }
    }
  }

  private persist(): void {
    fs.mkdirSync(path.dirname(this.storePath), { recursive: true });
    fs.writeFileSync(
      this.storePath,
      JSON.stringify(Array.from(this.records.values())),
      "utf-8",
    );
  }

  async isAvailable(): Promise<boolean> {
    return true;
  }

  async upsertChunks(collectionName: ChromaCollectionName, chunks: MemoryChunk[]): Promise<void> {
    if (chunks.length === 0) return;
    this.ensureLoaded();
    for (const chunk of chunks) {
      this.records.set(chunk.id, {
        chunkId: chunk.id,
        memoryId: chunk.memoryId,
        collectionName,
        sourceType: chunk.metadata.sourceType,
        projectId: chunk.metadata.projectId ?? "",
        sensitivity: chunk.metadata.sensitivity,
        chunkIndex: chunk.metadata.chunkIndex,
        content: chunk.content,
        vector: embedText(chunk.content),
      });
    }
    this.persist();
  }

  async deleteByMemoryId(collectionName: ChromaCollectionName, memoryId: string): Promise<void> {
    this.ensureLoaded();
    let changed = false;
    for (const [key, rec] of this.records.entries()) {
      if (rec.collectionName === collectionName && rec.memoryId === memoryId) {
        this.records.delete(key);
        changed = true;
      }
    }
    if (changed) this.persist();
  }

  async query(
    collectionName: ChromaCollectionName | undefined,
    queryText: string,
    filters: MemorySearchFilters,
    limit: number,
  ): Promise<Array<{ chunkId: string; memoryId: string; content: string; chunkIndex: number; score: number }>> {
    this.ensureLoaded();
    const qVec = embedText(queryText);
    const matches: Array<{
      chunkId: string;
      memoryId: string;
      content: string;
      chunkIndex: number;
      score: number;
    }> = [];

    for (const rec of this.records.values()) {
      if (collectionName && rec.collectionName !== collectionName) continue;
      if (filters.projectId && rec.projectId !== filters.projectId) continue;
      if (filters.sourceType && rec.sourceType !== filters.sourceType) continue;

      const score = cosineSimilarity(qVec, rec.vector);
      if (score > 0.05) {
        matches.push({
          chunkId: rec.chunkId,
          memoryId: rec.memoryId,
          content: rec.content,
          chunkIndex: rec.chunkIndex,
          score,
        });
      }
    }

    return matches.sort((a, b) => b.score - a.score).slice(0, limit);
  }
}
