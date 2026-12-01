import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import fs from "node:fs";
import path from "node:path";

export interface PreparedStatement {
  run(...params: unknown[]): { changes: number | bigint; lastInsertRowid: number | bigint };
  get(...params: unknown[]): unknown;
  all(...params: unknown[]): unknown[];
}

export interface DbConnection {
  exec(sql: string): void;
  prepare(sql: string): PreparedStatement;
  transaction<T>(fn: () => T): () => T;
  close(): void;
}

export function openDatabase(dbPath: string): DbConnection {
  if (dbPath !== ":memory:") {
    const dir = path.dirname(dbPath);
    fs.mkdirSync(dir, { recursive: true });
  }

  const raw = new DatabaseSync(dbPath);
  raw.exec("PRAGMA journal_mode = WAL;");
  raw.exec("PRAGMA foreign_keys = ON;");
  raw.exec("PRAGMA busy_timeout = 5000;");

  return {
    exec(sql: string) {
      raw.exec(sql);
    },
    prepare(sql: string): PreparedStatement {
      const stmt = raw.prepare(sql);
      return {
        run(...params: unknown[]) {
          return stmt.run(...(params as SQLInputValue[]));
        },
        get(...params: unknown[]) {
          return stmt.get(...(params as SQLInputValue[]));
        },
        all(...params: unknown[]) {
          return stmt.all(...(params as SQLInputValue[]));
        },
      };
    },
    transaction<T>(fn: () => T): () => T {
      return () => {
        raw.exec("BEGIN IMMEDIATE");
        try {
          const result = fn();
          raw.exec("COMMIT");
          return result;
        } catch (err) {
          raw.exec("ROLLBACK");
          throw err;
        }
      };
    },
    close() {
      raw.close();
    },
  };
}
