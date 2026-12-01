---
name: generate-project-memory
description: Index the current project and generate durable memories in personal-agent-memory MCP.
disable-model-invocation: true
---
Analyze the current project using `personal-agent-project` (`index_project` and `get_project_overview`, or workspace files if not yet indexed), summarize its tech stack, architecture, entrypoints, and build/test commands, and save those durable facts using `remember_fact` on `personal-agent-memory` (never store secrets).

If the MCP servers are not configured yet, run `node dist/cli/index.js mcp-config` (or `--format toml` / `--relative`) in this repo to generate the MCP configuration.
