import { Command } from "commander";
import { loadConfig } from "../config/index.js";
import { formatMcpConfig, type McpConfigFormat } from "../config/mcpConfig.js";
import { createLogger } from "../config/logger.js";
import { AuditLogger } from "../db/audit.js";
import { openDatabase } from "../db/connection.js";
import { runMigrations } from "../db/migrator.js";
import { createGatewayServer } from "../gateway/server.js";
import { startMemoryMcpStdio } from "../mcp/memoryServer.js";
import { startProjectMcpStdio } from "../mcp/projectServer.js";
import { AutoVectorStore } from "../memory/chromaStore.js";
import { ChatIngestor, parseChatExportFile } from "../memory/ingestors/chatIngestor.js";
import { DocumentIngestor } from "../memory/ingestors/documentIngestor.js";
import { SqliteMemoryStore } from "../memory/sqliteMemoryStore.js";
import type { Sensitivity } from "../memory/types.js";
import { ProjectIndexer } from "../projects/indexer.js";

function bootstrap() {
  const config = loadConfig();
  const db = openDatabase(config.dbPath);
  runMigrations(db);
  const vectorStore = new AutoVectorStore(config.chromaUrl, config.chromaEnabled);
  const memoryStore = new SqliteMemoryStore(db, vectorStore);
  const audit = new AuditLogger(db);
  return { config, db, vectorStore, memoryStore, audit };
}

const program = new Command();

program
  .name("personal-agent")
  .description("Personal AI Agent CLI (SQLite + Chroma + MCP + Gateway)")
  .version("0.1.0");

program
  .command("migrate")
  .description("Run SQLite database migrations")
  .action(() => {
    const config = loadConfig();
    const db = openDatabase(config.dbPath);
    const result = runMigrations(db);
    console.log(JSON.stringify({ dbPath: config.dbPath, ...result }, null, 2));
    db.close();
  });

program
  .command("gateway")
  .description("Start the Fastify Personal Gateway")
  .action(async () => {
    const deps = bootstrap();
    const logger = createLogger("gateway");
    const app = createGatewayServer(deps);
    await app.listen({ host: deps.config.gatewayHost, port: deps.config.gatewayPort });
    logger.info(
      {
        url: `http://${deps.config.gatewayHost}:${deps.config.gatewayPort}`,
        tokenPreview: `${deps.config.bearerToken.slice(0, 6)}...`,
      },
      "Personal Gateway listening",
    );
    console.log(`Personal Gateway listening at http://${deps.config.gatewayHost}:${deps.config.gatewayPort}`);
    console.log(`Bearer token: ${deps.config.bearerToken}`);
  });

program
  .command("mcp")
  .description("Start the Memory MCP server over stdio")
  .action(async () => {
    const deps = bootstrap();
    await startMemoryMcpStdio({
      db: deps.db,
      memoryStore: deps.memoryStore,
      audit: deps.audit,
    });
  });

program
  .command("mcp-project")
  .description("Start the Project Understanding MCP server over stdio")
  .action(async () => {
    const deps = bootstrap();
    await startProjectMcpStdio({
      db: deps.db,
      memoryStore: deps.memoryStore,
      audit: deps.audit,
    });
  });

program
  .command("mcp-config")
  .description("Print the MCP server configuration for this installation")
  .option("-f, --format <format>", "Output format: json | toml", "json")
  .option("-r, --relative", "Use relative paths instead of resolved absolute paths", false)
  .option("--db <path>", "Custom AGENT_DB_PATH")
  .option("--chroma-url <url>", "Custom CHROMA_URL")
  .action((opts: { format: string; relative: boolean; db?: string; chromaUrl?: string }) => {
    const output = formatMcpConfig({
      format: opts.format as McpConfigFormat,
      relative: opts.relative,
      dbPath: opts.db,
      chromaUrl: opts.chromaUrl,
    });
    console.log(output);
  });

program
  .command("index-project <projectPath>")
  .description("Index a local project repository into SQLite and vector memory")
  .action(async (projectPath: string) => {
    const deps = bootstrap();
    const indexer = new ProjectIndexer(deps.db, deps.memoryStore);
    const result = await indexer.indexProject(projectPath);
    deps.audit.log({
      actor: "cli",
      action: "project.index",
      resource: result.rootPath,
      decision: "allowed",
    });
    console.log(JSON.stringify(result, null, 2));
    deps.db.close();
  });

program
  .command("remember <content>")
  .description("Remember a fact or note")
  .option("-p, --project <projectId>", "Project ID")
  .option("-s, --sensitivity <level>", "normal | private", "normal")
  .action(async (content: string, opts: { project?: string; sensitivity: string }) => {
    const deps = bootstrap();
    const memory = await deps.memoryStore.remember({
      content,
      projectId: opts.project,
      sensitivity: opts.sensitivity as Sensitivity,
      sourceType: "note",
    });
    deps.audit.log({
      actor: "cli",
      action: "memory.remember",
      resource: memory.id,
      decision: "allowed",
    });
    console.log(JSON.stringify(memory, null, 2));
    deps.db.close();
  });

program
  .command("search <query>")
  .description("Search stored memories")
  .option("-p, --project <projectId>", "Project ID")
  .option("-l, --limit <n>", "Max results", "10")
  .action(async (query: string, opts: { project?: string; limit: string }) => {
    const deps = bootstrap();
    const results = await deps.memoryStore.search(query, {
      projectId: opts.project,
      limit: Number(opts.limit),
    });
    console.log(JSON.stringify(results, null, 2));
    deps.db.close();
  });

program
  .command("ingest-file <filePath>")
  .description("Ingest a .txt, .md, or .pdf file into memory")
  .option("-p, --project <projectId>", "Project ID")
  .option("-s, --sensitivity <level>", "normal | private")
  .action(async (filePath: string, opts: { project?: string; sensitivity?: Sensitivity }) => {
    const deps = bootstrap();
    const ingestor = new DocumentIngestor(deps.db, deps.memoryStore);
    const result = await ingestor.ingestFile(filePath, {
      projectId: opts.project,
      sensitivity: opts.sensitivity,
    });
    console.log(JSON.stringify(result, null, 2));
    deps.db.close();
  });

program
  .command("ingest-url <url>")
  .description("Fetch and ingest a web page into memory")
  .option("-p, --project <projectId>", "Project ID")
  .option("-s, --sensitivity <level>", "normal | private")
  .action(async (url: string, opts: { project?: string; sensitivity?: Sensitivity }) => {
    const deps = bootstrap();
    const ingestor = new DocumentIngestor(deps.db, deps.memoryStore);
    const result = await ingestor.ingestUrl(url, {
      projectId: opts.project,
      sensitivity: opts.sensitivity,
    });
    console.log(JSON.stringify(result, null, 2));
    deps.db.close();
  });

program
  .command("import-chat <filePath>")
  .description("Import a JSON or Markdown chat export")
  .option("-p, --project <projectId>", "Project ID")
  .option("-t, --title <title>", "Conversation title")
  .action(async (filePath: string, opts: { project?: string; title?: string }) => {
    const deps = bootstrap();
    const ingestor = new ChatIngestor(deps.db, deps.memoryStore);
    const parsed = parseChatExportFile(filePath);
    const result = await ingestor.importChat({
      ...parsed,
      projectId: opts.project ?? parsed.projectId,
      title: opts.title ?? parsed.title,
    });
    console.log(JSON.stringify(result, null, 2));
    deps.db.close();
  });

program.parseAsync(process.argv).catch((err) => {
  console.error(err);
  process.exit(1);
});
