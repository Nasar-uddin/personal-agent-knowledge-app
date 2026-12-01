export type SourceType = "chat" | "note" | "document" | "code" | "web";
export type Sensitivity = "normal" | "private" | "secret";
export type EmbeddingStatus = "pending" | "completed" | "failed";

export type ChromaCollectionName =
  | "personal_notes"
  | "chat_knowledge"
  | "projects"
  | "code"
  | "documentation"
  | "temporary_context";

export interface Memory {
  id: string;
  content: string;
  summary: string;
  sourceType: SourceType;
  sourceId: string;
  projectId?: string;
  sensitivity: Sensitivity;
  expiresAt?: string;
  confidence: number;
  embeddingStatus: EmbeddingStatus;
  collectionName: ChromaCollectionName;
  createdAt: string;
  updatedAt: string;
}

export interface SourceRecord {
  id: string;
  sourceType: SourceType;
  title?: string;
  uri?: string;
  contentHash?: string;
  projectId?: string;
  sensitivity: Sensitivity;
  metadata?: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
}

export interface ChunkMetadata {
  memoryId: string;
  sourceType: SourceType;
  projectId?: string;
  sensitivity: Sensitivity;
  createdAt: string;
  chunkIndex: number;
  filePath?: string;
  gitCommit?: string;
}

export interface MemoryChunk {
  id: string;
  memoryId: string;
  collectionName: ChromaCollectionName;
  chunkIndex: number;
  content: string;
  metadata: ChunkMetadata;
}

export interface RememberInput {
  content: string;
  summary?: string;
  sourceType?: SourceType;
  sourceId?: string;
  sourceTitle?: string;
  sourceUri?: string;
  projectId?: string;
  sensitivity?: Sensitivity;
  expiresAt?: string;
  confidence?: number;
  collectionName?: ChromaCollectionName;
  filePath?: string;
}

export interface MemorySearchFilters {
  projectId?: string;
  sourceType?: SourceType;
  maxSensitivity?: Sensitivity;
  collectionName?: ChromaCollectionName;
  limit?: number;
}

export interface MemoryCitation {
  sourceId: string;
  sourceType: SourceType;
  title?: string;
  uri?: string;
  chunkIndex?: number;
}

export interface MemorySearchResult {
  memory: Memory;
  matchedChunk: string;
  score: number;
  citation: MemoryCitation;
}

export interface VectorStore {
  isAvailable(): Promise<boolean>;
  upsertChunks(collection: ChromaCollectionName, chunks: MemoryChunk[]): Promise<void>;
  deleteByMemoryId(collection: ChromaCollectionName, memoryId: string): Promise<void>;
  query(
    collection: ChromaCollectionName | undefined,
    queryText: string,
    filters: MemorySearchFilters,
    limit: number,
  ): Promise<Array<{ chunkId: string; memoryId: string; content: string; chunkIndex: number; score: number }>>;
}

export interface MemoryStore {
  remember(input: RememberInput): Promise<Memory>;
  search(query: string, filters?: MemorySearchFilters): Promise<MemorySearchResult[]>;
  getById(id: string): Promise<Memory | null>;
  update(id: string, content: string, summary?: string): Promise<Memory | null>;
  forget(id: string): Promise<boolean>;
  listByProject(projectId: string, maxSensitivity?: Sensitivity): Promise<Memory[]>;
  listProjectIds(maxSensitivity?: Sensitivity): Array<{ projectId: string; count: number }>;
}
