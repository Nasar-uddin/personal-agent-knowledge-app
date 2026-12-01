import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { buildMcpConfig, formatMcpConfig, resolvePackageRoot } from "../src/config/mcpConfig.js";

describe("MCP config generator and example", () => {
  it("keeps relative paths in config/mcp.example.json", () => {
    const examplePath = path.join(resolvePackageRoot(), "config", "mcp.example.json");
    const parsed = JSON.parse(fs.readFileSync(examplePath, "utf8"));

    expect(parsed.mcpServers["personal-agent-memory"].args).toEqual(["./dist/cli/index.js", "mcp"]);
    expect(parsed.mcpServers["personal-agent-memory"].env.AGENT_DB_PATH).toBe("./data/agent.db");
    expect(parsed.mcpServers["personal-agent-project"].args).toEqual(["./dist/cli/index.js", "mcp-project"]);
    expect(parsed.mcpServers["personal-agent-project"].env.AGENT_DB_PATH).toBe("./data/agent.db");
  });

  it("builds resolved absolute paths with forward slashes by default", () => {
    const config = buildMcpConfig({
      rootDir: "D:\\Code\\MCP\\graphini",
      chromaUrl: "http://127.0.0.1:8000",
    });

    expect(config.mcpServers["personal-agent-memory"].args).toEqual([
      "D:/Code/MCP/graphini/dist/cli/index.js",
      "mcp",
    ]);
    expect(config.mcpServers["personal-agent-project"].args).toEqual([
      "D:/Code/MCP/graphini/dist/cli/index.js",
      "mcp-project",
    ]);
    expect(config.mcpServers["personal-agent-memory"].env.AGENT_DB_PATH).toBe(
      "D:/Code/MCP/graphini/data/agent.db",
    );
  });

  it("supports relative mode and custom overrides", () => {
    const config = buildMcpConfig({
      relative: true,
      chromaUrl: "http://127.0.0.1:9000",
    });

    expect(config.mcpServers["personal-agent-memory"].args).toEqual(["./dist/cli/index.js", "mcp"]);
    expect(config.mcpServers["personal-agent-memory"].env).toEqual({
      AGENT_DB_PATH: "./data/agent.db",
      CHROMA_URL: "http://127.0.0.1:9000",
    });
  });

  it("formats TOML output and rejects unsupported formats", () => {
    const toml = formatMcpConfig({
      format: "toml",
      relative: true,
      chromaUrl: "http://127.0.0.1:8000",
    });

    expect(toml).toContain("[mcp_servers.personal-agent-memory]");
    expect(toml).toContain('args = ["./dist/cli/index.js", "mcp"]');
    expect(toml).toContain("[mcp_servers.personal-agent-project]");
    expect(toml).toContain('AGENT_DB_PATH = "./data/agent.db"');

    expect(() => formatMcpConfig({ format: "yaml" as "json" })).toThrow(/Unsupported format/);
  });
});
