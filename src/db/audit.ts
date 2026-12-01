import crypto from "node:crypto";
import type { DbConnection } from "./connection.js";

export type AuditDecision = "allowed" | "denied" | "pending" | "error";

export interface AuditEventInput {
  actor: string;
  action: string;
  toolName?: string;
  resource?: string;
  sensitivity?: string;
  decision: AuditDecision;
  details?: Record<string, unknown>;
}

export interface AuditEventRow {
  id: string;
  actor: string;
  action: string;
  tool_name: string | null;
  resource: string | null;
  sensitivity: string | null;
  decision: AuditDecision;
  details_json: string | null;
  created_at: string;
}

const REDACT_KEYS = new Set(["token", "apiKey", "secret", "password", "authorization"]);

function redactObject(obj: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (REDACT_KEYS.has(k)) {
      out[k] = "[REDACTED]";
    } else if (v && typeof v === "object" && !Array.isArray(v)) {
      out[k] = redactObject(v as Record<string, unknown>);
    } else {
      out[k] = v;
    }
  }
  return out;
}

export class AuditLogger {
  constructor(private readonly db: DbConnection) {}

  log(input: AuditEventInput): string {
    const id = crypto.randomUUID();
    const detailsJson = input.details ? JSON.stringify(redactObject(input.details)) : null;

    this.db
      .prepare(
        `INSERT INTO audit_events (id, actor, action, tool_name, resource, sensitivity, decision, details_json, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        input.actor,
        input.action,
        input.toolName ?? null,
        input.resource ?? null,
        input.sensitivity ?? null,
        input.decision,
        detailsJson,
        new Date().toISOString(),
      );

    return id;
  }

  listRecent(limit = 50): AuditEventRow[] {
    return this.db
      .prepare(
        `SELECT id, actor, action, tool_name, resource, sensitivity, decision, details_json, created_at
         FROM audit_events
         ORDER BY created_at DESC
         LIMIT ?`,
      )
      .all(limit) as AuditEventRow[];
  }
}
