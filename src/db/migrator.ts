import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { DbConnection } from "./connection.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export interface MigrationResult {
  applied: string[];
  skipped: string[];
}

export function runMigrations(
  db: DbConnection,
  migrationsDir = path.resolve(__dirname, "migrations"),
): MigrationResult {
  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version TEXT PRIMARY KEY,
      applied_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);

  const files = fs
    .readdirSync(migrationsDir)
    .filter((f) => f.endsWith(".sql"))
    .sort();

  const existing = new Set<string>(
    (db.prepare("SELECT version FROM schema_migrations").all() as Array<{ version: string }>).map(
      (r) => r.version,
    ),
  );

  const applied: string[] = [];
  const skipped: string[] = [];

  for (const file of files) {
    if (existing.has(file)) {
      skipped.push(file);
      continue;
    }

    const sql = fs.readFileSync(path.join(migrationsDir, file), "utf-8");
    const applyTx = db.transaction(() => {
      db.exec(sql);
      db.prepare("INSERT INTO schema_migrations (version) VALUES (?)").run(file);
    });
    applyTx();
    applied.push(file);
  }

  return { applied, skipped };
}
