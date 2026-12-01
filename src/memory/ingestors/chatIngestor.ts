import crypto from "node:crypto";
import fs from "node:fs";
import type { DbConnection } from "../../db/connection.js";
import { extractFactsFromText, summarizeText, type ExtractedFact } from "../extractor.js";
import type { Memory, MemoryStore, Sensitivity } from "../types.js";

export interface ImportedMessage {
  role: "system" | "user" | "assistant" | "tool";
  content: string;
  createdAt?: string;
}

export interface ChatExportInput {
  title?: string;
  projectId?: string;
  sourcePlatform?: string;
  sensitivity?: Sensitivity;
  messages: ImportedMessage[];
}

export interface ChatImportResult {
  conversationId: string;
  messageCount: number;
  summaryMemory: Memory;
  extractedFacts: Memory[];
  pendingConfirmationFacts: ExtractedFact[];
}

export function parseChatExportFile(filePath: string): ChatExportInput {
  const raw = fs.readFileSync(filePath, "utf-8").trim();
  if (filePath.endsWith(".json")) {
    const parsed = JSON.parse(raw) as
      | ChatExportInput
      | Array<{ role: string; content: string; createdAt?: string }>;

    if (Array.isArray(parsed)) {
      return {
        messages: parsed.map((m) => ({
          role: normalizeRole(m.role),
          content: String(m.content ?? ""),
          createdAt: m.createdAt,
        })),
      };
    }

    return {
      title: parsed.title,
      projectId: parsed.projectId,
      sourcePlatform: parsed.sourcePlatform,
      sensitivity: parsed.sensitivity,
      messages: (parsed.messages ?? []).map((m) => ({
        role: normalizeRole(m.role),
        content: String(m.content ?? ""),
        createdAt: m.createdAt,
      })),
    };
  }

  // Simple Markdown chat parser: lines starting with "**User:**" / "**Assistant:**" or "User:" / "Assistant:"
  const blocks = raw.split(/\n(?=(?:\*\*)?(?:User|Assistant|System)(?:\*\*)?:)/i);
  const messages: ImportedMessage[] = [];
  for (const block of blocks) {
    const match = block.match(/^(?:\*\*)?(User|Assistant|System)(?:\*\*)?:\s*([\s\S]*)$/i);
    if (match) {
      messages.push({
        role: normalizeRole(match[1]),
        content: match[2].trim(),
      });
    }
  }
  return { messages };
}

function normalizeRole(role: string): "system" | "user" | "assistant" | "tool" {
  const lower = role.toLowerCase();
  if (lower === "user" || lower === "human") return "user";
  if (lower === "assistant" || lower === "ai" || lower === "model") return "assistant";
  if (lower === "system") return "system";
  return "tool";
}

export class ChatIngestor {
  constructor(
    private readonly db: DbConnection,
    private readonly memoryStore: MemoryStore,
  ) {}

  async importChat(input: ChatExportInput): Promise<ChatImportResult> {
    if (!input.messages || input.messages.length === 0) {
      throw new Error("Chat export contains no messages");
    }

    const conversationId = crypto.randomUUID();
    const now = new Date().toISOString();
    const sensitivity: Sensitivity = input.sensitivity ?? "normal";
    const title =
      input.title ?? summarizeText(input.messages[0].content, 80) ?? "Imported Conversation";

    const tx = this.db.transaction(() => {
      this.db
        .prepare(
          `INSERT INTO conversations (id, title, project_id, source_platform, sensitivity, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          conversationId,
          title,
          input.projectId ?? null,
          input.sourcePlatform ?? "import",
          sensitivity,
          now,
          now,
        );

      const insertMsg = this.db.prepare(
        `INSERT INTO messages (id, conversation_id, role, content, summary, created_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
      );

      for (const msg of input.messages) {
        insertMsg.run(
          crypto.randomUUID(),
          conversationId,
          msg.role,
          msg.content,
          summarizeText(msg.content, 120),
          msg.createdAt ?? now,
        );
      }
    });
    tx();

    const transcript = input.messages
      .map((m) => `${m.role.toUpperCase()}: ${m.content}`)
      .join("\n\n");

    const summaryMemory = await this.memoryStore.remember({
      content: transcript,
      summary: `Conversation "${title}": ${summarizeText(transcript, 160)}`,
      sourceType: "chat",
      sourceId: conversationId,
      sourceTitle: title,
      projectId: input.projectId,
      sensitivity,
      collectionName: "chat_knowledge",
    });

    const candidates = extractFactsFromText(
      input.messages
        .filter((m) => m.role === "user" || m.role === "assistant")
        .map((m) => m.content)
        .join("\n"),
    );

    const extractedFacts: Memory[] = [];
    const pendingConfirmationFacts: ExtractedFact[] = [];

    for (const fact of candidates) {
      if (fact.requiresConfirmation) {
        pendingConfirmationFacts.push(fact);
        continue;
      }
      const saved = await this.memoryStore.remember({
        content: fact.content,
        summary: fact.summary,
        sourceType: "chat",
        sourceId: conversationId,
        sourceTitle: `Fact from ${title}`,
        projectId: input.projectId,
        sensitivity: fact.suggestedSensitivity,
        confidence: fact.confidence,
        collectionName: "chat_knowledge",
      });
      extractedFacts.push(saved);
    }

    return {
      conversationId,
      messageCount: input.messages.length,
      summaryMemory,
      extractedFacts,
      pendingConfirmationFacts,
    };
  }
}
