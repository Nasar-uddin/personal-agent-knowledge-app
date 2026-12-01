# Personal AI Agent — Implementation Plan

This document translates [requirements.md](file:///d:/ExperimentCode/packages/graphini/requirements.md) into an actionable, phased implementation plan with atomic steps and post-setup basic usage guides (including MCP tool connection) for each phase.

---

## Target Directory Layout

```text
graphini/
├── src/
│   ├── config/          # Environment, workspace allowlists, sensitivity & policy config
│   ├── db/              # SQLite connection, migration runner, typed Kysely/SQLite queries
│   │   └── migrations/  # Ordered SQL/TS migrations
│   ├── memory/          # MemoryStore interface, SQLite metadata repo, Chroma adapter, chunker, ingestion, fact extractor
│   ├── mcp/             # MCP server(s) exposing Memory, Project, Computer, and Task tools
│   ├── gateway/         # Fastify HTTP/SSE Personal Gateway, auth, audit middleware, routes
│   ├── providers/       # ChatProvider interface + Claude, OpenAI-compatible, Ollama, llama.cpp, Copilot adapters
│   ├── projects/        # Repository indexer, AST/symbol extractor, Git integration, patch review
│   ├── automation/      # Allowlisted file/PowerShell/Playwright tools & approval gates
│   ├── workers/         # SQLite-backed task queue, cron scheduler, job runner
│   └── cli/             # CLI entrypoints (setup, migrate, ingest, mcp, gateway, backup)
├── config/              # Example JSON/YAML configs (allowlists, mcp client templates)
├── data/                # SQLite database file(s) (gitignored)
├── chroma/              # Local Chroma persistent data (gitignored)
├── tests/               # Unit and integration tests
├── package.json
└── tsconfig.json
```

---

## Phase 1: Foundation

**Goal:** Establish the TypeScript/Node.js codebase, SQLite migration system, `MemoryStore` abstraction (SQLite + Chroma), audit logging, MCP Memory Server, and Fastify Personal Gateway.

### Atomic Steps

1. **1.1 Project Scaffolding & Tooling**
   - Initialize `package.json` (`type: "module"` or NodeNext TypeScript setup), `tsconfig.json`, `.gitignore`, and `vitest` (or Node test runner) for automated testing.
   - Install core dependencies: `fastify`, `@modelcontextprotocol/sdk`, `chromadb`, `better-sqlite3`, `zod`, `pino`, `commander`, `dotenv` (optional local config).
2. **1.2 Configuration & Structured Logging**
   - Create `src/config/index.ts` validated with `zod` (paths for SQLite DB, Chroma URL/collection prefix, gateway host `127.0.0.1`, port, bearer token, default sensitivity).
   - Create `src/config/logger.ts` using `pino` with redaction rules for tokens/secrets.
3. **1.3 SQLite Database & Migration System**
   - Create `src/db/connection.ts` using `better-sqlite3` with WAL mode and foreign keys enabled.
   - Create `src/db/migrator.ts` tracking applied migrations in a `schema_migrations` table.
   - Add initial migration `001_initial.sql` creating core tables: `memories`, `sources`, `conversations`, `messages`, `projects`, `project_files`, `entities`, `tasks`, `scheduled_jobs`, `job_runs`, `permissions`, `audit_events`.
4. **1.4 `MemoryStore` Interface, SQLite Repository & Chroma Adapter**
   - Define `MemoryStore` interface in `src/memory/types.ts` (decoupling the app from Chroma internals).
   - Implement `SqliteMemoryRepository` for authoritative memory/source CRUD, sensitivity filtering, and expiration/soft-delete support.
   - Implement `ChromaVectorStore` in `src/memory/chromaStore.ts` managing collections (`personal_notes`, `chat_knowledge`, `projects`, `code`, `documentation`, `temporary_context`) with `ChunkMetadata`.
   - Include a local deterministic/lexical fallback or configurable embedding provider so tests and offline environments work even when a Chroma server is not running.
5. **1.5 Audit Event Logger**
   - Implement `src/db/audit.ts` recording tool calls, actor, target resource, sensitivity, decision (`allowed` | `denied` | `pending`), and redacted metadata into `audit_events`.
6. **1.6 Memory MCP Server**
   - Implement `src/mcp/memoryServer.ts` using `@modelcontextprotocol/sdk` (`McpServer` + `StdioServerTransport` and optional HTTP/SSE transport).
   - Register Phase 1 tools:
     - `search_memory(query, filters)`
     - `remember_fact(content, project, sensitivity)`
     - `update_memory(id, content)`
     - `forget_memory(id)`
     - `list_project_memories(project)`
   - Wire every tool call through the audit logger.
7. **1.7 Personal Gateway (Fastify)**
   - Implement `src/gateway/server.ts` bound strictly to `127.0.0.1` by default.
   - Add bearer-token authentication middleware for local/remote clients.
   - Expose REST endpoints: `GET /health`, `POST /memories`, `GET /memories/search`, `PATCH /memories/:id`, `DELETE /memories/:id`, `GET /audit`.
8. **1.8 CLI Entrypoints**
   - Add `src/cli/index.ts` (`commander`) with subcommands: `migrate`, `gateway`, `mcp`, `remember`, `search`.

### Basic Usage Plan (After Setup)

1. **Install & Migrate:**
   ```powershell
   npm install
   npm run build
   npm run migrate
   ```
2. **Start Chroma (Optional for vector search; falls back to SQLite FTS/lexical if offline):**
   ```powershell
   chroma run --path ./chroma --port 8000
   ```
3. **Start the Personal Gateway:**
   ```powershell
   npm run gateway
   # Listens on http://127.0.0.1:3456
   ```
4. **Connect MCP Tools to VS Code / Claude Desktop:**
   Add the Memory MCP server to `.vscode/mcp.json` or `claude_desktop_config.json`:
   ```json
   {
     "mcpServers": {
       "personal-agent-memory": {
         "command": "node",
         "args": ["d:/ExperimentCode/packages/graphini/dist/cli/index.js", "mcp"]
       }
     }
   }
   ```
5. **Verify Basic Operations:**
   - In VS Code Chat or Claude: *"Remember that my preferred test runner is Vitest for project graphini."* -> invokes `remember_fact`.
   - Ask: *"What test runner do I prefer for graphini?"* -> invokes `search_memory`.
   - Or via CLI: `node dist/cli/index.js remember "My timezone is Asia/Dhaka" --project personal` and `node dist/cli/index.js search "timezone"`.

**Exit Criterion:** Remember, search, update, and forget personal facts through VS Code, Claude, or the CLI/Gateway with full SQLite audit logs.

---

## Phase 2: Document and Chat Knowledge

**Goal:** Ingest personal documents (plain-text, Markdown, PDF, web pages) and chat exports, chunk by semantic boundaries, extract summaries and durable facts with sensitivity checks, and support project-scoped search with source citations.

### Atomic Steps

1. **2.1 Semantic & Token-Aware Chunker**
   - Implement `src/memory/chunker.ts` splitting Markdown/text by headings, paragraphs, and max token/character bounds with configurable overlap.
   - Attach `ChunkMetadata` (`memoryId`, `sourceType`, `projectId`, `sensitivity`, `createdAt`, `chunkIndex`, `filePath`).
2. **2.2 Document Ingestion Pipeline (Text, Markdown, PDF, Web)**
   - Implement `src/memory/ingestors/textIngestor.ts` for `.txt` and `.md` files (extracting title/frontmatter and SHA-256 content hash for deduplication).
   - Implement `src/memory/ingestors/pdfIngestor.ts` using `pdf-parse` (or fallback parser) to extract text and page metadata.
   - Implement `src/memory/ingestors/webIngestor.ts` to fetch a URL, strip boilerplate/scripts/styles, and extract clean readable text + canonical URL.
   - Record source metadata in `sources` table and chunks in `memories` + Chroma `documentation` / `personal_notes` collections.
3. **2.3 Chat Export Importer & Conversation Recorder**
   - Implement `src/memory/ingestors/chatIngestor.ts` supporting normalized JSON/Markdown chat exports (VS Code/Claude/ChatGPT formats).
   - Persist `conversations` and `messages` in SQLite and index summaries/chunks in Chroma `chat_knowledge`.
4. **2.4 Summary & Durable Fact Extraction**
   - Implement `src/memory/extractor.ts` with a pluggable summarizer/fact-extractor interface (rule-based/heuristic baseline + optional LLM `ChatProvider` hook).
   - Enforce sensitivity gating: never silently store `secret` or speculative text as verified facts; flag sensitive candidates for confirmation.
5. **2.5 Explicit Memory Correction, Deletion & Conversation Search**
   - Add `search_conversation_history(query, filters)` MCP tool and Gateway endpoint.
   - Ensure `update_memory` and `forget_memory` update/remove both SQLite records and corresponding Chroma chunks atomically.
6. **2.6 Project-Scoped & Citation-Rich Search**
   - Enhance `search_memory` to filter by `projectId`, `sourceType`, and max `sensitivity` (`normal` vs `private`), returning source citations (`sourceId`, `uri`/`filePath`, `chunkIndex`, `score`).
7. **2.7 CLI & Gateway Ingestion Endpoints**
   - Add CLI commands `ingest-file`, `ingest-url`, `import-chat` and Gateway routes `POST /ingest/document`, `POST /ingest/url`, `POST /ingest/chat`, `GET /conversations/search`.

### Basic Usage Plan (After Setup)

1. **Ingest Local Documents:**
   ```powershell
   node dist/cli/index.js ingest-file ./docs/notes.md --project personal --sensitivity normal
   node dist/cli/index.js ingest-file ./docs/spec.pdf --project work
   ```
2. **Ingest a Web Page or Chat Export:**
   ```powershell
   node dist/cli/index.js ingest-url https://modelcontextprotocol.io/docs --project graphini
   node dist/cli/index.js import-chat ./exports/claude-chat.json --project graphini
   ```
3. **Query via Connected MCP Tools:**
   - `search_memory(query: "MCP transport", filters: { projectId: "graphini" })` -> returns matching chunks with source citations.
   - `search_conversation_history(query: "architecture decision")` -> searches imported and live chat history.
   - `update_memory(id, content)` / `forget_memory(id)` -> corrects or deletes outdated facts across SQLite and Chroma.

**Exit Criterion:** Search across personal documents, web pages, and conversations with accurate project scoping and source references.

---

## Phase 3: Project Understanding

**Goal:** Index local codebases safely with Git awareness, symbol/dependency extraction, and patch-review workflows without unrestricted filesystem access.

### Atomic Steps

1. **3.1 Project Detector & Safe File Enumerator**
   - Detect project type & package manager (`package.json`, `pyproject.toml`, `Cargo.toml`, etc.).
   - Enumerate source files while ignoring `node_modules`, `.git`, build outputs, binaries, and secret files (`.env`, `*.pem`, `*.key`).
2. **3.2 Code Chunker & Symbol/Dependency Extractor**
   - Parse TS/JS (via TypeScript compiler API or lightweight AST) to extract functions, classes, interfaces, imports, exports, and TODOs.
   - Store structured records in `projects` and `project_files`, and embed code chunks in Chroma `code` collection.
3. **3.3 Git-Aware Incremental Indexing**
   - Use `simple-git` to track `last_indexed_commit` and file hashes so only changed files are re-indexed.
4. **3.4 Project MCP Server Tools**
   - Implement `index_project`, `search_code`, `get_project_overview`, `find_symbol`, `get_file_dependencies`, `git_status`, `git_diff`.
5. **3.5 Test/Build Runner & Patch Review**
   - Implement `run_tests(project)` using allowlisted project scripts.
   - Implement `propose_patch(project, plan)` and `apply_patch(project, patch)` using isolated Git worktrees and approval storage before committing.

### Basic Usage Plan (After Setup)

1. Connect `personal-agent-project` MCP server in VS Code / Claude.
2. Run `index_project(path: "d:/ExperimentCode/packages/graphini")`.
3. Ask: *"Where is MemoryStore implemented?"* -> uses `find_symbol` / `search_code`.
4. Ask: *"Run the test suite and propose a patch for X"* -> uses `run_tests` and `propose_patch` for human review.

**Exit Criterion:** The agent can explain, search, test, and propose reviewed patches for a project without unrestricted filesystem access.

---

## Phase 4: Controlled PC Automation

**Goal:** Enable safe, allowlisted Windows file operations, PowerShell commands, application launching, and Playwright browser automation behind explicit permission gates.

### Atomic Steps

1. **4.1 Permission Policy Engine**
   - Enforce tiered levels (`Read`, `Draft`, `Execute`, `Modify`, `Sensitive`, `System`) stored in `permissions`.
   - Enforce workspace allowlists and a hard denylist for credential stores, browser profiles, and system directories.
2. **4.2 Computer MCP File Tools**
   - Implement `read_file`, `search_files`, `create_file`, `edit_file` strictly scoped to allowlisted directories.
3. **4.3 Allowlisted PowerShell & App Launcher**
   - Implement `run_allowed_command(command, workingDirectory)` with per-command allowlist validation (no arbitrary shell injection) and `open_application(name)`.
4. **4.4 Playwright Browser Automation & Screenshots**
   - Implement `take_screenshot()` and controlled Playwright workflows for approved tasks.
5. **4.5 Approval Gates & Execution Recording**
   - Require explicit confirmation for `Modify`, `Sensitive`, and `System` actions; log exact command and output in `audit_events`.

### Basic Usage Plan (After Setup)

1. Configure `config/allowlist.json` with approved directories and PowerShell commands.
2. Connect `personal-agent-computer` MCP server.
3. Trigger a workflow (e.g., *"Search `~/Documents/Reports`, summarize today's CSV, and take a screenshot of the dashboard"*), approving sensitive steps when prompted.

**Exit Criterion:** The agent completes a known PC workflow safely, reproducibly, and with full command/output auditing.

---

## Phase 5: Scheduled Agents

**Goal:** Run approved recurring or background tasks reliably via a SQLite-backed job queue, cron scheduler, and Windows Task Scheduler integration.

### Atomic Steps

1. **5.1 Database-Backed Task Queue & Worker**
   - Implement `src/workers/queue.ts` and `src/workers/runner.ts` managing `tasks`, `scheduled_jobs`, and `job_runs` states (`manual`, `pending`, `running`, `paused`, `failed`, `completed`, `cancelled`).
2. **5.2 Cron Scheduler & Retry Policy**
   - Integrate `node-cron` with configurable retry counts, backoff, expiration dates, and permission profiles.
3. **5.3 Task MCP Tools**
   - Expose `create_task`, `run_task`, `pause_task`, `cancel_task`, `list_task_runs`.
4. **5.4 Windows Task Scheduler Integration**
   - Provide PowerShell/CLI helpers to register the worker service with Windows Task Scheduler (`schtasks`) so tasks run even when VS Code is closed.
5. **5.5 Notifications & Autonomous Monitoring**
   - Add local notifications/logs for job completion and failures (e.g., daily engineering summary, nightly re-index).

### Basic Usage Plan (After Setup)

1. Create a manual task via MCP: `create_task(title: "Nightly Re-index", prompt: "Re-index graphini", schedule: "0 2 * * *")`.
2. Test manually with `run_task(taskId)` and inspect `list_task_runs(taskId)`.
3. Register the background worker with `node dist/cli/index.js install-scheduler`.

**Exit Criterion:** Approved recurring tasks execute autonomously on schedule when VS Code is closed, with full execution logs.

---

## Phase 6: Hardening, Model Providers & Backups

**Goal:** Add interchangeable LLM provider adapters, encrypted secret/backup handling, retention policies, rate/budget limits, dashboard controls, and comprehensive automated tests.

### Atomic Steps

1. **6.1 `ChatProvider` Adapters**
   - Implement `ChatProvider` interface (`complete`, `stream`) with adapters for Claude, OpenAI-compatible APIs, Ollama, llama.cpp, and VS Code/Copilot.
2. **6.2 Secret Store & Scanner**
   - Integrate Windows Credential Manager (or DPAPI-encrypted local vault) so no plaintext API keys live in `.env` or SQLite.
   - Add pre-index secret scanner and log redactor.
3. **6.3 Backup, Restore & Encrypted Exports**
   - Implement CLI/scheduled scripts to back up SQLite (`VACUUM INTO`) + Chroma collections with optional encryption.
4. **6.4 Retention, Rate & Budget Limits**
   - Enforce `expiresAt` cleanup jobs, per-provider token/cost budgets, and rate limits on the Gateway.
5. **6.5 Web Dashboard & Full Test Suite**
   - Add lightweight web dashboard for inspecting memories, approvals, jobs, and audit logs.
   - Expand unit, integration, and security-boundary tests across all layers.

### Basic Usage Plan (After Setup)

1. Store model API keys in Windows Credential Manager via `node dist/cli/index.js secret set ANTHROPIC_API_KEY`.
2. Switch providers in config without migrating any SQLite/Chroma data.
3. Run `node dist/cli/index.js backup --encrypt` to create an encrypted snapshot.

**Exit Criterion:** All privileged tool calls are audited, secrets are isolated, backups are verifiable, and providers are hot-swappable.
