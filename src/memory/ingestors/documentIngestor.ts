import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { DbConnection } from "../../db/connection.js";
import { detectSensitivity, summarizeText } from "../extractor.js";
import type { Memory, MemoryStore, Sensitivity } from "../types.js";

export interface IngestResult {
  deduplicated: boolean;
  sourceId: string;
  memory?: Memory;
  warning?: string;
}

function sha256(content: string | Buffer): string {
  return crypto.createHash("sha256").update(content).digest("hex");
}

function stripHtmlToText(html: string): { title?: string; text: string } {
  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const title = titleMatch ? titleMatch[1].replace(/\s+/g, " ").trim() : undefined;

  const cleaned = html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, " ")
    .replace(/<\/(p|div|h[1-6]|li|tr|br|section|article)>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

  return { title, text: cleaned };
}

export class DocumentIngestor {
  constructor(
    private readonly db: DbConnection,
    private readonly memoryStore: MemoryStore,
  ) {}

  async ingestFile(
    filePath: string,
    options: { projectId?: string; sensitivity?: Sensitivity } = {},
  ): Promise<IngestResult> {
    const absPath = path.resolve(filePath);
    if (!fs.existsSync(absPath)) {
      throw new Error(`File not found: ${absPath}`);
    }

    const ext = path.extname(absPath).toLowerCase();
    let text = "";
    let title = path.basename(absPath);

    if (ext === ".pdf") {
      const buffer = fs.readFileSync(absPath);
      const pdfParseModule = await import("pdf-parse");
      const pdfParse = (pdfParseModule.default ?? pdfParseModule) as (
        data: Buffer,
      ) => Promise<{ text: string; info?: { Title?: string } }>;
      const parsed = await pdfParse(buffer);
      text = parsed.text?.trim() ?? "";
      if (parsed.info?.Title) title = parsed.info.Title;
    } else if (ext === ".md" || ext === ".txt" || ext === ".markdown") {
      text = fs.readFileSync(absPath, "utf-8").trim();
      const headingMatch = text.match(/^#\s+(.+)$/m);
      if (headingMatch) title = headingMatch[1].trim();
    } else {
      throw new Error(`Unsupported file extension "${ext}". Supported: .txt, .md, .markdown, .pdf`);
    }

    if (!text) {
      throw new Error(`No readable text extracted from ${absPath}`);
    }

    return this.ingestText({
      text,
      title,
      uri: `file://${absPath.replace(/\\/g, "/")}`,
      sourceType: "document",
      projectId: options.projectId,
      sensitivity: options.sensitivity,
      filePath: absPath,
    });
  }

  async ingestUrl(
    url: string,
    options: { projectId?: string; sensitivity?: Sensitivity } = {},
  ): Promise<IngestResult> {
    const response = await fetch(url, {
      headers: { "User-Agent": "GraphiniPersonalAgent/0.1" },
    });
    if (!response.ok) {
      throw new Error(`Failed to fetch ${url}: HTTP ${response.status}`);
    }

    const contentType = response.headers.get("content-type") ?? "";
    const raw = await response.text();
    let title: string | undefined;
    let text: string;

    if (contentType.includes("html") || raw.trimStart().startsWith("<")) {
      const extracted = stripHtmlToText(raw);
      title = extracted.title ?? url;
      text = extracted.text;
    } else {
      title = url;
      text = raw.trim();
    }

    if (!text) {
      throw new Error(`No readable content extracted from ${url}`);
    }

    return this.ingestText({
      text,
      title,
      uri: url,
      sourceType: "web",
      projectId: options.projectId,
      sensitivity: options.sensitivity,
    });
  }

  async ingestText(input: {
    text: string;
    title?: string;
    uri?: string;
    sourceType: "document" | "web" | "note";
    projectId?: string;
    sensitivity?: Sensitivity;
    filePath?: string;
  }): Promise<IngestResult> {
    const contentHash = sha256(input.text);
    const existing = this.db
      .prepare("SELECT id FROM sources WHERE content_hash = ? AND project_id IS ?")
      .get(contentHash, input.projectId ?? null) as { id: string } | undefined;

    if (existing) {
      return { deduplicated: true, sourceId: existing.id };
    }

    const detected = detectSensitivity(input.text);
    if (detected.sensitivity === "secret") {
      return {
        deduplicated: false,
        sourceId: "",
        warning: `Blocked ingestion: ${detected.reason}. Remove secrets before indexing.`,
      };
    }

    const sensitivity = input.sensitivity ?? detected.sensitivity;
    const sourceId = crypto.randomUUID();
    const now = new Date().toISOString();

    this.db
      .prepare(
        `INSERT INTO sources (id, source_type, title, uri, content_hash, project_id, sensitivity, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        sourceId,
        input.sourceType,
        input.title ?? null,
        input.uri ?? null,
        contentHash,
        input.projectId ?? null,
        sensitivity,
        now,
        now,
      );

    const memory = await this.memoryStore.remember({
      content: input.text,
      summary: summarizeText(input.text, 200),
      sourceType: input.sourceType,
      sourceId,
      sourceTitle: input.title,
      sourceUri: input.uri,
      projectId: input.projectId,
      sensitivity,
      collectionName: input.sourceType === "note" ? "personal_notes" : "documentation",
      filePath: input.filePath,
    });

    return {
      deduplicated: false,
      sourceId,
      memory,
    };
  }
}
