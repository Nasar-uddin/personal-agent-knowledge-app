---
name: list-memories
description: Show the list of stored memories from personal-agent-memory MCP.
disable-model-invocation: true
---
Call `search_memory` with `query: ""` (or `list_project_memories` if a project is specified) on the `personal-agent-memory` MCP server and present all matching memories clearly with their ID, projectId, sensitivity, and summary.

If the MCP servers are not configured yet, run `node dist/cli/index.js mcp-config` (or `--format toml` / `--relative`) in this repo to generate the MCP configuration.
