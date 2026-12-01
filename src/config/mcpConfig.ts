import path from "node:path";
import { fileURLToPath } from "node:url";

export type McpConfigFormat = "json" | "toml";

export interface McpConfigOptions {
  rootDir?: string;
  relative?: boolean;
  dbPath?: string;
  chromaUrl?: string;
  format?: McpConfigFormat;
}

export interface McpServerEntry {
  command: string;
  args: string[];
  env: {
    AGENT_DB_PATH: string;
    CHROMA_URL: string;
  };
}

export interface McpConfigObject {
  mcpServers: {
    "personal-agent-memory": McpServerEntry;
    "personal-agent-project": McpServerEntry;
  };
}

function toPosixPath(value: string): string {
  return value.replace(/\\/g, "/");
}

/**
 * Resolve the Graphini package root directory from this module's location.
 */
export function resolvePackageRoot(): string {
  const currentDir = path.dirname(fileURLToPath(import.meta.url));
  return path.resolve(currentDir, "..", "..");
}

/**
 * Build the MCP server configuration object for this Graphini installation.
 */
export function buildMcpConfig(options: McpConfigOptions = {}): McpConfigObject {
  const rootDir = options.rootDir ?? resolvePackageRoot();
  const useRelative = options.relative ?? false;
  const chromaUrl = options.chromaUrl ?? process.env.CHROMA_URL ?? "http://127.0.0.1:8000";

  const cliEntry = useRelative
    ? "./dist/cli/index.js"
    : toPosixPath(path.resolve(rootDir, "dist", "cli", "index.js"));

  const dbPath = options.dbPath
    ? toPosixPath(options.dbPath)
    : useRelative
      ? "./data/agent.db"
      : toPosixPath(path.resolve(rootDir, "data", "agent.db"));

  return {
    mcpServers: {
      "personal-agent-memory": {
        command: "node",
        args: [cliEntry, "mcp"],
        env: {
          AGENT_DB_PATH: dbPath,
          CHROMA_URL: chromaUrl,
        },
      },
      "personal-agent-project": {
        command: "node",
        args: [cliEntry, "mcp-project"],
        env: {
          AGENT_DB_PATH: dbPath,
          CHROMA_URL: chromaUrl,
        },
      },
    },
  };
}

function formatToml(config: McpConfigObject): string {
  const lines: string[] = [];
  for (const [name, server] of Object.entries(config.mcpServers)) {
    lines.push(`[mcp_servers.${name}]`);
    lines.push(`command = ${JSON.stringify(server.command)}`);
    lines.push(`args = [${server.args.map((arg) => JSON.stringify(arg)).join(", ")}]`);
    lines.push("");
    lines.push(`[mcp_servers.${name}.env]`);
    for (const [key, val] of Object.entries(server.env)) {
      lines.push(`${key} = ${JSON.stringify(val)}`);
    }
    lines.push("");
  }
  return lines.join("\n").trimEnd();
}

/**
 * Format the MCP server configuration as JSON or TOML.
 */
export function formatMcpConfig(options: McpConfigOptions = {}): string {
  const format = options.format ?? "json";
  if (format !== "json" && format !== "toml") {
    throw new Error(`Unsupported format "${String(format)}". Expected "json" or "toml".`);
  }
  const config = buildMcpConfig(options);
  return format === "toml" ? formatToml(config) : JSON.stringify(config, null, 2);
}
