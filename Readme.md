# Graphini Personal AI Agent

A local-first Personal AI Agent built with TypeScript, Node.js, SQLite (`node:sqlite`), Chroma, Fastify, and the Model Context Protocol (MCP).

### Quick MCP Config

Run the CLI from the repository root (after `npm.cmd run build`) to print a ready-to-paste MCP configuration for your machine:

```powershell
node dist/cli/index.js mcp-config
```

Use `--format toml` for Codex (`~/.codex/config.toml`) or `--relative` for relative paths.

---

## Features (Currently Implemented)

- **SQLite Authoritative Store & Migrations:** Structured storage for memories, sources, conversations, messages, audit events, and future project/task tables.
- **Embedded Vector Store + External Chroma Support:** Runs an in-process persistent vector store (`./chroma/embedded-vectors.json`) automatically with zero extra installation, and seamlessly uses an external Chroma server if one is running at `CHROMA_URL`.
- **Memory MCP Server:** Exposes `search_memory`, `remember_fact`, `update_memory`, `forget_memory`, `list_project_memories`, and `search_conversation_history` over `stdio`.
- **Project Understanding MCP Server:** Indexes local repositories with Git awareness, extracts TypeScript/JS symbols & imports, ignores secrets, runs allowlisted tests, and manages patch proposals in isolated Git worktrees (`index_project`, `search_code`, `get_project_overview`, `find_symbol`, `get_file_dependencies`, `git_status`, `git_diff`, `run_tests`, `propose_patch`, `apply_patch`).
- **Fastify Personal Gateway:** Local-only (`127.0.0.1`) HTTP API with bearer-token authentication and redacted audit logging.
- **Document & Chat Ingestion:** Ingest `.txt`, `.md`, `.pdf` files, web URLs, and JSON/Markdown chat exports with SHA-256 deduplication, semantic chunking, durable fact extraction, and secret/sensitivity gating.

---

## Prerequisites

- **Node.js:** v22.5+ (tested on Node `v26.7.0`, uses built-in `node:sqlite` — no C++ build tools required)
- **npm:** Included with Node.js (on Windows PowerShell, use `npm.cmd` if script execution policy blocks `npm.ps1`)
- **Chroma (Optional):** Local Chroma server if you want vector embeddings in addition to SQLite lexical search

---

## Installation

```powershell
# 1. Install dependencies
npm.cmd install

# 2. Build TypeScript and copy SQL migrations to dist/
npm.cmd run build

# 3. Initialize/migrate the SQLite database
npm.cmd run migrate
```

---

## How to Run

### 1. Vector Store (Automatic — No Extra Install Needed)

When you start the gateway or MCP server, `AutoVectorStore` automatically runs the built-in **Embedded Vector Store** in-process and persists vectors to `./chroma/embedded-vectors.json`.

*(Optional)* If you prefer an external Python Chroma server, start it on port `8000` and the app will detect and use it automatically:

```powershell
chroma run --path ./chroma --port 8000
```

### 2. Start the Personal Gateway & Web Interface

```powershell
npm.cmd run gateway
```

By default, the gateway listens on `http://127.0.0.1:3456` and prints a generated bearer token (unless `GATEWAY_TOKEN` is set in your environment).

Open `http://127.0.0.1:3456/` in your browser, paste the printed Bearer Token into the top bar, and click **Connect** to access all Memory, Ingestion, Project, and Audit endpoints from the web dashboard.

### 3. Connect MCP Tools to VS Code or Claude Desktop

Generate a ready-to-paste MCP configuration with resolved paths for your current machine directly from the CLI:

```powershell
# Print JSON config with resolved absolute paths (recommended for global MCP clients)
node dist/cli/index.js mcp-config

# Or via npm script (use --silent to omit npm banner)
npm.cmd run --silent mcp-config

# Print TOML config (for Codex ~/.codex/config.toml)
node dist/cli/index.js mcp-config --format toml

# Print config with relative paths
node dist/cli/index.js mcp-config --relative
```

Or copy the relative-path template from [config/mcp.example.json](file:///d:/Code/MCP/graphini/config/mcp.example.json) into your `.vscode/mcp.json` or `claude_desktop_config.json`:

```json
{
  "mcpServers": {
    "personal-agent-memory": {
      "command": "node",
      "args": ["./dist/cli/index.js", "mcp"],
      "env": {
        "AGENT_DB_PATH": "./data/agent.db",
        "CHROMA_URL": "http://127.0.0.1:8000"
      }
    },
    "personal-agent-project": {
      "command": "node",
      "args": ["./dist/cli/index.js", "mcp-project"],
      "env": {
        "AGENT_DB_PATH": "./data/agent.db",
        "CHROMA_URL": "http://127.0.0.1:8000"
      }
    }
  }
}
```

---

## How to Use

### CLI Commands

```powershell
# Remember a fact
node dist/cli/index.js remember "Graphini uses Vitest for testing" --project graphini --sensitivity normal

# Search memories
node dist/cli/index.js search "Vitest" --project graphini

# Ingest a local document (.txt, .md, .pdf)
node dist/cli/index.js ingest-file ./requirements.md --project graphini

# Ingest a web page
node dist/cli/index.js ingest-url https://modelcontextprotocol.io/docs --project graphini

# Import a JSON or Markdown chat export
node dist/cli/index.js import-chat ./exports/chat.json --project graphini --title "Architecture Notes"

# Index a local project repository
node dist/cli/index.js index-project .
```

### MCP Tools & `/` Slash Prompts (in VS Code Chat / Claude)

Once connected, you can type `/` in VS Code Chat to invoke the built-in prompts directly:

- `/personal-agent-memory` (or MCP prompt `/mcp.personal-agent-memory.memory`) — Run any custom instruction (list memories, generate project memory, remember, search, forget).
- `/list-memories` (or MCP prompt `/mcp.personal-agent-memory.list-memories`) — List all stored memories (optionally filtered by project).
- `/generate-project-memory` (or MCP prompt `/mcp.personal-agent-memory.generate-project-memory`) — Index/analyze the current project and save durable architecture & stack memories.
- MCP prompt `/mcp.personal-agent-project.project-agent` — Run custom instructions using indexed project understanding and Git tools.

#### Other Agents (Antigravity, Claude Code, Codex, Cursor)

Make sure `npm.cmd run build` has been run so `dist/cli/index.js` exists.

**Works automatically inside this repository:**
- **Antigravity (AGY):** Reads `.agent/skills/personal-agent-memory/SKILL.md` and `.agent/workflows/personal-agent-memory.md` automatically.
- **Claude Code:** Reads `.mcp.json` and `.claude/commands/personal-agent-memory.md` (with `$ARGUMENTS`) automatically when launched in this folder (approve the `.mcp.json` servers on first prompt).
- **Cursor:** Reads `.cursor/mcp.json` and `.cursor/commands/personal-agent-memory.md` automatically when opening this folder (enable the MCP toggle in Cursor Settings if prompted).

**Requires a one-time global config copy:**
- **OpenAI Codex CLI:** `.agents/skills/personal-agent-memory/SKILL.md` and `AGENTS.md` load automatically, but MCP servers must be added to your global `~/.codex/config.toml` (`C:\Users\<YourUser>\.codex\config.toml`) using [config/codex.mcp.example.toml](file:///d:/ExperimentCode/packages/graphini/config/codex.mcp.example.toml).
- **Claude Desktop:** Copy the `mcpServers` block from [config/mcp.example.json](file:///d:/ExperimentCode/packages/graphini/config/mcp.example.json) into `%APPDATA%\Claude\claude_desktop_config.json` and restart Claude Desktop.

> **Using across other projects:** All MCP configs use absolute paths to `dist/cli/index.js` and `data/agent.db`. To use `/personal-agent-memory` in any repository, copy the skill/command and MCP config into your user-global directories (`~/.claude/commands/`, `~/.gemini/antigravity/skills/`, `~/.codex/config.toml`, etc.).

Your AI client can also invoke these MCP tools directly:

- `remember_fact(content, project?, sensitivity?, summary?)` — Store a confirmed fact (`secret` sensitivity is blocked from memory storage).
- `search_memory(query?, projectId?, sourceType?, maxSensitivity?, limit?)` — Search memories (leave `query` empty to list all) with project/sensitivity filtering and source citations.
- `update_memory(id, content, summary?)` — Update an existing memory across SQLite and Chroma.
- `forget_memory(id)` — Soft-delete a memory and remove its chunks.
- `list_project_memories(project, maxSensitivity?)` — List memories scoped to a project.
- `search_conversation_history(query, projectId?, limit?)` — Search imported/recorded chat messages.

> **Visible MCP Change Notices:** All MCP mutation tools (`remember_fact`, `update_memory`, `forget_memory`, `index_project`, `apply_patch`) return a highlighted `> [!NOTE]` MCP Change callout, and the workspace agent rules/skills instruct assistants to update `personal-agent-memory` on project changes and show that highlighted short note at the end of the chat.

### Gateway REST API

All endpoints except `/health` require `Authorization: Bearer <token>`.

| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `GET` | `/health` | Gateway and Chroma status |
| `POST` | `/memories` | Store a new memory |
| `GET` | `/memories/search` | List all or search memories (`q` optional, `projectId`, `sourceType`, `maxSensitivity`, `limit`) |
| `GET` | `/memories/projects` | List all distinct project IDs with memory counts |
| `PATCH` | `/memories/:id` | Update a memory |
| `DELETE` | `/memories/:id` | Forget a memory |
| `GET` | `/memories/project/:projectId` | List memories for a project |
| `POST` | `/ingest/file` | Ingest `.txt`, `.md`, or `.pdf` file |
| `POST` | `/ingest/url` | Fetch and ingest a web URL |
| `POST` | `/ingest/chat` | Import chat messages or export file |
| `GET` | `/conversations/search?q=...` | Search conversation history |
| `POST` | `/projects/index` | Index a local project repository |
| `GET` | `/projects/:project/overview` | Get project overview & files |
| `GET` | `/projects/search-code?q=...` | Search indexed project code |
| `GET` | `/projects/find-symbol?symbol=...` | Find symbols across indexed projects |
| `GET` | `/audit` | View recent redacted audit events |

---

## Environment Variables

| Variable | Default | Description |
| :--- | :--- | :--- |
| `AGENT_DB_PATH` | `./data/agent.db` | Path to SQLite database |
| `CHROMA_URL` | `http://127.0.0.1:8000` | Chroma server URL |
| `CHROMA_ENABLED` | `true` | Set `false` to disable Chroma queries |
| `GATEWAY_HOST` | `127.0.0.1` | Fastify bind address |
| `GATEWAY_PORT` | `3456` | Fastify port |
| `GATEWAY_TOKEN` | *(auto-generated)* | Static bearer token (min 16 chars) |
| `LOG_LEVEL` | `info` | Pino log level |
| `AGENT_PROFILE` | `personal` | `personal`, `work`, or `public` |

---

## Testing & Verification

```powershell
# TypeScript typecheck
npm.cmd run typecheck

# Run automated test suite (Vitest)
npm.cmd test
```
