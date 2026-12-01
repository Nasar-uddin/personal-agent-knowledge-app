# Personal Agent Plan

## Selected Stack

- **Language:** TypeScript
- **Runtime:** Node.js 20+
- **Knowledge store:** Chroma
- **Metadata/store:** SQLite
- **Protocol:** MCP
- **Models:** Claude, Copilot, VS Code, or local Ollama through interchangeable adapters
- **Windows automation:** PowerShell, scheduled tasks, Playwright, and MCP tools
- **Local queue:** SQLite + a worker service
- **Repository understanding:** local file indexer plus code/chunk metadata
- **User interface:** VS Code chat, optional web dashboard

Chroma handles semantic retrieval; SQLite handles chats, tasks, source metadata, permissions, audit logs, and scheduled jobs. SQLite keeps the system inspectable and easier to back up.

## System Architecture

```text
Claude / Copilot / VS Code / Web UI
                 |
          Personal Gateway
                 |
        ┌────────┴────────┐
        │  MCP Orchestrator│
        └────────┬────────┘
                 |
  ┌──────────────┼──────────────────┐
  │              │                  │
Memory MCP   Computer MCP       Project MCP
  │              │                  │
SQLite         Windows             Repository
Chroma         PowerShell          Index
Audit log      Playwright          Git
Task queue     App APIs            Builds/tests
```

## Core Services

### 1. Personal Gateway

Responsibilities:

- Authenticate local clients
- Validate MCP tool calls
- Route requests to the selected model
- Retrieve relevant memory
- Build context with source citations
- Record conversations
- Control permissions
- Schedule and execute jobs
- Return structured, auditable results

Create as a Fastify or Express service:

```text
C:\PersonalAgent
├── src/
│   ├── gateway/
│   ├── memory/
│   ├── mcp/
│   ├── workers/
│   ├── projects/
│   ├── automation/
│   ├── providers/
│   └── db/
├── chroma/
├── data/
├── config/
└── tests/
```

### 2. SQLite Metadata Store

Use SQLite for:

- Explicit memories and facts
- Conversation records
- Document and source metadata
- Project and repository indexes
- Permissions and tool policies
- Tasks and schedules
- Job execution history
- Approval requests
- Audit events
- Embedding/version information

Main tables:

```text
memories
sources
conversations
messages
projects
project_files
entities
tasks
scheduled_jobs
job_runs
permissions
audit_events
```

Example memory model:

```ts
interface Memory {
  id: string;
  content: string;
  summary: string;
  sourceType: "chat" | "note" | "document" | "code" | "web";
  sourceId: string;
  projectId?: string;
  sensitivity: "normal" | "private" | "secret";
  expiresAt?: string;
  confidence: number;
  embeddingStatus: "pending" | "completed" | "failed";
  createdAt: string;
  updatedAt: string;
}
```

Keep secrets outside SQLite. Store credentials in Windows Credential Manager or an encrypted local secret store.

### 3. Chroma Knowledge Store

Use Chroma collections for:

- `personal_notes`
- `chat_knowledge`
- `projects`
- `code`
- `documentation`
- `temporary_context`

Store only document chunks and stable IDs in Chroma. Keep the authoritative content and access metadata in SQLite.

Every chunk can include metadata:

```ts
interface ChunkMetadata {
  memoryId: string;
  sourceType: string;
  projectId?: string;
  sensitivity: string;
  createdAt: string;
  chunkIndex: number;
  filePath?: string;
  gitCommit?: string;
}
```

Collection filtering prevents private or inactive project context from appearing in unrelated conversations.

## Memory Pipeline

```text
Document/chat/file
        |
Chunk by semantic boundaries
        |
Extract entities and durable facts
        |
Store source and metadata in SQLite
        |
Generate embeddings
        |
Store chunks in Chroma
        |
Search and return only relevant evidence
```

For chats:

1. Save the raw message, if allowed.
2. Generate a short summary.
3. Extract confirmed facts.
4. Ask before storing sensitive or personally consequential facts.
5. Link the fact to its source conversation.
6. Assign a project and sensitivity level.
7. Allow later correction or deletion.
8. Never silently treat speculative conversation text as a verified fact.

## MCP Tools

### Memory tools

```text
search_memory(query, filters)
remember_fact(content, project, sensitivity)
update_memory(id, content)
forget_memory(id)
search_conversation_history(query)
list_project_memories(project)
```

### Computer tools

```text
read_file(path)
search_files(pattern)
create_file(path, content)
edit_file(path, oldText, newText)
run_allowed_command(command, workingDirectory)
open_application(name)
take_screenshot()
```

### Project tools

```text
index_project(path)
search_code(query)
get_project_overview(project)
find_symbol(symbol)
get_file_dependencies(path)
git_status(project)
git_diff(project)
run_tests(project)
propose_patch(project, plan)
apply_patch(project, patch)
```

### Task tools

```text
create_task(title, prompt, schedule)
run_task(taskId)
pause_task(taskId)
cancel_task(taskId)
list_task_runs(taskId)
```

MCP should expose narrow operations. For example, do not expose unrestricted shell access if the agent only needs approved build, test, Git, and PowerShell commands.

## Computer and Coding Permissions

Permission levels:

- **Read:** search files, inspect code, retrieve Git status
- **Draft:** generate patches and reports
- **Execute:** run approved builds, tests, linters, and scripts
- **Modify:** edit project files
- **Sensitive:** send messages, delete files, move data, change system settings
- **System:** install software or alter security settings

Implementation rules:

- Restrict file tools to a configured workspace allowlist.
- Block access to secrets, password stores, browser profiles, and credential directories.
- Use per-command allowlists for PowerShell.
- Treat generated shell commands as untrusted input.
- Require confirmation for deletion, external publishing, installation, and sending messages.
- Run project commands with explicit working directories.
- Record the exact command and output for approved executions.
- Use a Git worktree for substantial implementation work.
- Store task patches for review instead of silently committing them.

## Project Understanding

Build a code index containing:

- File summaries
- Symbols
- Imports and exports
- Call relationships
- Git metadata
- README and configuration
- Test mappings
- TODOs and dependencies
- Build and run instructions
- Last indexed commit

On project indexing:

1. Detect project type and package manager.
2. Read important manifests and documentation.
3. Enumerate source files.
4. Ignore build outputs, dependencies, caches, secrets, and binaries.
5. Chunk code by function, class, interface, and module.
6. Extract symbols and dependencies.
7. Store project metadata in SQLite.
8. Embed searchable summaries and code in Chroma.
9. Refresh changed files using Git state or file hashes.

This lets the agent answer questions such as:

- “Explain authentication in this project.”
- “Where is the retry policy implemented?”
- “Which files changed in the latest feature?”
- “Create tests for this function.”
- “Run the smallest relevant test suite.”

## Scheduled Tasks

Use Windows Task Scheduler for process-level startup and rescheduling. Use a database-backed queue for task execution.

Recommended schedule states:

```text
manual
pending
running
paused
failed
completed
cancelled
```

A scheduled job should contain:

- Prompt
- Target project
- Required tools
- Permission profile
- Trigger or cron expression
- Retry policy
- Notification preference
- Expiration date
- Active execution status

Example tasks:

- Review changed files every morning
- Run tests after a Git update
- Summarize downloaded reports
- Check project dependencies weekly
- Export knowledge backups
- Re-index recently changed projects
- Generate a daily engineering summary

Start with manual execution and add scheduling after the execution pipeline is reliable.

## Model Provider Adapter

```ts
interface ChatProvider {
  complete(request: ChatRequest): Promise<ChatResponse>;
  stream(request: ChatRequest): AsyncIterable<ChatEvent>;
}
```

Implement adapters for:

- VS Code/Copilot
- Claude
- OpenAI-compatible APIs
- Ollama
- llama.cpp

The gateway, memory, MCP tools, and security policy remain provider-independent. Switching models should not require knowledge migration.

## Security and Trust

Recommended controls:

- Local-only listener by default
- Loopback binding, such as `127.0.0.1`
- OAuth or a generated local bearer token for remote clients
- Separate read and execution permissions
- No plaintext API keys in environment or source files
- Encryption for exported knowledge and backups
- Full audit event history
- Memory deletion and source correction tools
- Automated backups
- Minimum retention periods
- Redaction for logs
- Secret scanners before indexing repositories
- A denylist for credentials and sensitive system files

Use separate profiles for personal, work, and public knowledge.

## Phased Delivery

### Phase 1: Foundation

- Create the Node.js/TypeScript project
- Add SQLite migrations
- Add Chroma client
- Add memory add/search/delete tools
- Add an MCP server
- Add a local web or VS Code interface
- Add basic audit logs

**Exit criterion:** Remember and retrieve personal facts through VS Code or Claude.

### Phase 2: Document and Chat Knowledge

- Add plain-text, Markdown, PDF, and web ingestion
- Add chunking and metadata
- Import selected chat exports
- Add summaries and fact extraction
- Add explicit memory correction/deletion
- Add project-scoped search

**Exit criterion:** Search across personal documents and conversations with source references.

### Phase 3: Project Understanding

- Add repository indexing
- Extract symbols and dependencies
- Add Git-aware indexing
- Add code search
- Add test and build tool definitions
- Add patch generation and review

**Exit criterion:** The agent can explain and modify a project without unrestricted filesystem access.

### Phase 4: Controlled PC Automation

- Add an allowlisted file MCP server
- Add PowerShell command execution
- Add Playwright browser automation
- Add approval gates
- Add application launch tools
- Add screenshots and report generation

**Exit criterion:** The agent can complete a known PC workflow safely and reproducibly.

### Phase 5: Scheduled Agents

- Add task queue and job executor
- Add recurring schedules
- Add retries and notifications
- Add progress and execution logs
- Add Windows startup integration
- Add autonomous project monitoring

**Exit criterion:** Agents can perform approved recurring work when VS Code is closed.

### Phase 6: Hardening

- Add automated tests
- Add backup/restore
- Encrypt sensitive exports
- Add local model support
- Add rate and budget limits
- Add memory retention policies
- Add dashboard controls
- Audit every privileged tool call

## Recommended Packages

```text
fastify
@modelcontextprotocol/sdk
chromadb
better-sqlite3
kysely
zod
pino
commander
simple-git
playwright
ollama
pdf-parse
tiktoken
node-cron
```

Use a migration system for SQLite. Do not rely on hand-managed database tables.

## Chroma versus SQLite-only

Chroma is appropriate for this plan because it provides collection management, embeddings, filtering, and persistent vector storage. SQLite remains responsible for authoritative structured data and is better for tasks and audit events.

If Chroma becomes unstable or is no longer needed, move the vector layer to PostgreSQL with pgvector or Qdrant; the application should depend on an internal `MemoryStore` interface rather than on Chroma APIs directly.

## First Technical Goal

Build one repository with:

- SQLite message and memory tables
- Chroma memory collection
- MCP `search_memory`, `remember`, and `forget` tools
- A VS Code/Claude-compatible gateway
- Markdown/document import
- Chroma and SQLite backup scripts
- A read-only project indexer

This gives you a useful personal knowledge agent quickly, while keeping the PC automation and scheduled execution layers isolated until the retrieval and permission model is stable.