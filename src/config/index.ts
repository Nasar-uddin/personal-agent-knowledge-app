import { z } from "zod";
import path from "node:path";
import crypto from "node:crypto";

const ConfigSchema = z.object({
  dbPath: z.string().default(path.resolve(process.cwd(), "data", "agent.db")),
  chromaUrl: z.string().default("http://127.0.0.1:8000"),
  chromaEnabled: z.boolean().default(true),
  gatewayHost: z.string().default("127.0.0.1"),
  gatewayPort: z.coerce.number().int().positive().default(3456),
  bearerToken: z.string().min(16).optional(),
  logLevel: z.enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"]).default("info"),
  defaultProfile: z.enum(["personal", "work", "public"]).default("personal"),
});

export type AppConfig = z.infer<typeof ConfigSchema> & {
  bearerToken: string;
};

let cachedConfig: AppConfig | null = null;

export function loadConfig(overrides: Partial<z.input<typeof ConfigSchema>> = {}): AppConfig {
  const raw = {
    dbPath: process.env.AGENT_DB_PATH ?? overrides.dbPath,
    chromaUrl: process.env.CHROMA_URL ?? overrides.chromaUrl,
    chromaEnabled:
      process.env.CHROMA_ENABLED !== undefined
        ? process.env.CHROMA_ENABLED !== "false"
        : overrides.chromaEnabled,
    gatewayHost: process.env.GATEWAY_HOST ?? overrides.gatewayHost,
    gatewayPort: process.env.GATEWAY_PORT ?? overrides.gatewayPort,
    bearerToken: process.env.GATEWAY_TOKEN ?? overrides.bearerToken,
    logLevel: process.env.LOG_LEVEL ?? overrides.logLevel,
    defaultProfile: process.env.AGENT_PROFILE ?? overrides.defaultProfile,
  };

  const parsed = ConfigSchema.parse(raw);
  const bearerToken = parsed.bearerToken ?? crypto.randomBytes(24).toString("hex");

  cachedConfig = {
    ...parsed,
    bearerToken,
  };
  return cachedConfig;
}

export function getConfig(): AppConfig {
  return cachedConfig ?? loadConfig();
}
