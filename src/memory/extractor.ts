import type { Sensitivity } from "./types.js";

export interface ExtractedFact {
  content: string;
  summary: string;
  confidence: number;
  suggestedSensitivity: Sensitivity;
  requiresConfirmation: boolean;
  reason?: string;
}

const SECRET_PATTERNS: Array<{ pattern: RegExp; label: string }> = [
  { pattern: /\b(sk-[a-zA-Z0-9]{20,}|ghp_[a-zA-Z0-9]{20,}|AKIA[0-9A-Z]{16})\b/, label: "API token/key" },
  { pattern: /\b(password|passwd|secret_key|private_key)\s*[:=]\s*\S+/i, label: "credential assignment" },
  { pattern: /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/, label: "private key block" },
];

const PRIVATE_PATTERNS: RegExp[] = [
  /\b(ssn|social security|bank account|credit card|medical|diagnosis|salary|home address)\b/i,
];

const FACT_SIGNAL_PATTERNS: RegExp[] = [
  /\b(i prefer|my preferred|we decided|decision:|rule:|always use|never use|my timezone|my email|architecture:|stack:)\b/i,
];

export function detectSensitivity(text: string): {
  sensitivity: Sensitivity;
  requiresConfirmation: boolean;
  reason?: string;
} {
  for (const { pattern, label } of SECRET_PATTERNS) {
    if (pattern.test(text)) {
      return {
        sensitivity: "secret",
        requiresConfirmation: true,
        reason: `Detected potential ${label}`,
      };
    }
  }

  for (const pattern of PRIVATE_PATTERNS) {
    if (pattern.test(text)) {
      return {
        sensitivity: "private",
        requiresConfirmation: true,
        reason: "Detected personally sensitive topic",
      };
    }
  }

  return { sensitivity: "normal", requiresConfirmation: false };
}

export function summarizeText(text: string, maxLength = 200): string {
  const clean = text.replace(/\s+/g, " ").trim();
  if (!clean) return "";
  if (clean.length <= maxLength) return clean;
  const cut = clean.slice(0, maxLength - 3);
  const lastSpace = cut.lastIndexOf(" ");
  return `${(lastSpace > 40 ? cut.slice(0, lastSpace) : cut).trim()}...`;
}

/**
 * Heuristic durable-fact extractor.
 * Never silently marks speculative or secret text as verified normal facts.
 */
export function extractFactsFromText(text: string): ExtractedFact[] {
  const sentences = text
    .split(/(?<=[.!?])\s+|\n+/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 15);

  const facts: ExtractedFact[] = [];
  for (const sentence of sentences) {
    // Skip questions or clearly speculative statements
    if (sentence.endsWith("?") || /\b(maybe|perhaps|might be|i guess|not sure)\b/i.test(sentence)) {
      continue;
    }

    const isFactSignal = FACT_SIGNAL_PATTERNS.some((p) => p.test(sentence));
    if (!isFactSignal) continue;

    const sens = detectSensitivity(sentence);
    facts.push({
      content: sentence,
      summary: summarizeText(sentence, 140),
      confidence: sens.requiresConfirmation ? 0.6 : 0.85,
      suggestedSensitivity: sens.sensitivity,
      requiresConfirmation: sens.requiresConfirmation,
      reason: sens.reason,
    });
  }

  return facts;
}
