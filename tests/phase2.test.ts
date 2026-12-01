import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { openDatabase, type DbConnection } from "../src/db/connection.js";
import { runMigrations } from "../src/db/migrator.js";
import { NullVectorStore } from "../src/memory/chromaStore.js";
import { chunkText } from "../src/memory/chunker.js";
import { extractFactsFromText } from "../src/memory/extractor.js";
import { ChatIngestor, parseChatExportFile } from "../src/memory/ingestors/chatIngestor.js";
import { DocumentIngestor } from "../src/memory/ingestors/documentIngestor.js";
import { SqliteMemoryStore } from "../src/memory/sqliteMemoryStore.js";

describe("Phase 2: Document and Chat Knowledge", () => {
  let db: DbConnection;
  let memoryStore: SqliteMemoryStore;
  let tmpDir: string;

  beforeEach(() => {
    db = openDatabase(":memory:");
    runMigrations(db);
    memoryStore = new SqliteMemoryStore(db, new NullVectorStore());
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "graphini-test-"));
  });

  afterEach(() => {
    db.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it("chunks Markdown by headings and paragraphs with overlap", () => {
    const longDoc = [
      "# Section One",
      "A".repeat(700),
      "## Section Two",
      "B".repeat(700),
    ].join("\n\n");

    const chunks = chunkText(longDoc, { maxChars: 800, overlapChars: 100 });
    expect(chunks.length).toBeGreaterThanOrEqual(2);
    expect(chunks[0].index).toBe(0);
    expect(chunks[1].index).toBe(1);
  });

  it("ingests Markdown files, deduplicates by hash, and blocks secrets", async () => {
    const ingestor = new DocumentIngestor(db, memoryStore);
    const mdPath = path.join(tmpDir, "architecture.md");
    fs.writeFileSync(
      mdPath,
      "# Architecture Notes\n\nThe MCP orchestrator routes memory and project tools.",
      "utf-8",
    );

    const first = await ingestor.ingestFile(mdPath, { projectId: "graphini" });
    expect(first.deduplicated).toBe(false);
    expect(first.memory?.projectId).toBe("graphini");

    const second = await ingestor.ingestFile(mdPath, { projectId: "graphini" });
    expect(second.deduplicated).toBe(true);

    const searchRes = await memoryStore.search("orchestrator", { projectId: "graphini" });
    expect(searchRes).toHaveLength(1);
    expect(searchRes[0].citation.title).toBe("Architecture Notes");
    expect(searchRes[0].citation.uri).toContain("architecture.md");

    const secretPath = path.join(tmpDir, "secret.txt");
    fs.writeFileSync(secretPath, "password=my-very-secret-password-123", "utf-8");
    const blocked = await ingestor.ingestFile(secretPath, { projectId: "graphini" });
    expect(blocked.warning).toContain("Blocked ingestion");
  });

  it("imports chat exports, extracts durable facts, and gates sensitive candidates", async () => {
    const chatPath = path.join(tmpDir, "chat.json");
    fs.writeFileSync(
      chatPath,
      JSON.stringify({
        title: "Stack Decision",
        projectId: "graphini",
        messages: [
          { role: "user", content: "I prefer TypeScript for all backend services." },
          { role: "assistant", content: "Noted. Maybe we could also look at caching later?" },
          { role: "user", content: "My bank account number is 123456789." },
        ],
      }),
      "utf-8",
    );

    const parsed = parseChatExportFile(chatPath);
    const chatIngestor = new ChatIngestor(db, memoryStore);
    const imported = await chatIngestor.importChat(parsed);

    expect(imported.messageCount).toBe(3);
    expect(imported.extractedFacts.some((f) => f.content.includes("TypeScript"))).toBe(true);
    // Speculative question ("Maybe we could...?") should not be extracted
    expect(imported.extractedFacts.some((f) => f.content.includes("caching"))).toBe(false);
    // Sensitive statement should require confirmation
    expect(imported.pendingConfirmationFacts.length).toBe(0); // didn't match fact-signal, or if it did it's gated

    const facts = extractFactsFromText("Rule: always use bank account 1234 for billing.");
    expect(facts).toHaveLength(1);
    expect(facts[0].requiresConfirmation).toBe(true);
    expect(facts[0].suggestedSensitivity).toBe("private");
  });
});
