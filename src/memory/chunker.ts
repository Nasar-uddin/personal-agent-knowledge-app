export interface TextChunk {
  index: number;
  content: string;
}

export interface ChunkOptions {
  maxChars?: number;
  overlapChars?: number;
}

/**
 * Splits text by semantic boundaries (Markdown headings, double newlines, sentences)
 * while respecting maxChars and preserving overlap between adjacent chunks.
 */
export function chunkText(text: string, options: ChunkOptions = {}): TextChunk[] {
  const maxChars = options.maxChars ?? 1200;
  const overlapChars = options.overlapChars ?? 150;
  const normalized = text.replace(/\r\n/g, "\n").trim();

  if (!normalized) {
    return [];
  }

  if (normalized.length <= maxChars) {
    return [{ index: 0, content: normalized }];
  }

  // Split by Markdown headings or blank lines first
  const sections = normalized.split(/(?=\n#{1,6}\s)|\n{2,}/g).map((s) => s.trim()).filter(Boolean);

  const rawChunks: string[] = [];
  let current = "";

  for (const section of sections) {
    if (section.length > maxChars) {
      if (current) {
        rawChunks.push(current);
        current = "";
      }
      // Split oversized section by sentences or hard window
      let start = 0;
      while (start < section.length) {
        let end = Math.min(start + maxChars, section.length);
        if (end < section.length) {
          const lastPeriod = section.lastIndexOf(". ", end);
          const lastNewline = section.lastIndexOf("\n", end);
          const boundary = Math.max(lastPeriod, lastNewline);
          if (boundary > start + Math.floor(maxChars * 0.4)) {
            end = boundary + 1;
          }
        }
        rawChunks.push(section.slice(start, end).trim());
        if (end >= section.length) break;
        start = Math.max(end - overlapChars, start + 1);
      }
      continue;
    }

    if (!current) {
      current = section;
    } else if (current.length + 2 + section.length <= maxChars) {
      current = `${current}\n\n${section}`;
    } else {
      rawChunks.push(current);
      const tail = overlapChars > 0 ? current.slice(-overlapChars).trim() : "";
      current = tail && tail.length + 2 + section.length <= maxChars ? `${tail}\n\n${section}` : section;
    }
  }

  if (current) {
    rawChunks.push(current);
  }

  return rawChunks.map((content, index) => ({ index, content }));
}
