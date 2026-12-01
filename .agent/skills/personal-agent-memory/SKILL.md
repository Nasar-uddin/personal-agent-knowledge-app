---
name: personal-agent-memory
description: "Mention Graphini Personal Agent MCP with any custom instruction (list memories, generate project memory, remember, search, forget)."
---
Use the `personal-agent-memory` (and `personal-agent-project` if needed) MCP tools to fulfill the user's request:

- **List memories:** Call `search_memory` with `query: ""` (or `list_project_memories` when a project ID is given) and display IDs, project IDs, summaries, and sensitivity.
- **Generate memory for this project:** Index/inspect the current workspace (e.g. `index_project` / `get_project_overview`), extract key architecture, stack, and command facts, and save them with `remember_fact`.
- **Remember / Update / Forget:** Call `remember_fact`, `update_memory`, or `forget_memory` (never store `secret` values in memory).
- **Custom instructions:** Follow the user's extra instructions using the MCP tools above.
- **Self-configure MCP (if tools are not connected yet):** Run `node dist/cli/index.js mcp-config` (or `--format toml` for Codex, `--relative` for relative paths) in this repo to print the MCP server configuration and add it to your MCP client config.
- **Keep memory synced & notify user:** Record project changes in `personal-agent-memory` and always append the highlighted `> [!NOTE]` MCP Change short note at the end of the chat response whenever an MCP mutation occurs.
