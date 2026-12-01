# Agent Instructions

- Use the `personal-agent-memory` MCP tools (`search_memory`, `remember_fact`, `update_memory`, `forget_memory`, `list_project_memories`, `search_conversation_history`) for persistent memory across sessions.
- Use the `personal-agent-project` MCP tools (`index_project`, `get_project_overview`, `search_code`, `find_symbol`, `get_file_dependencies`, `git_status`, `git_diff`, `run_tests`, `propose_patch`, `apply_patch`) for repository understanding.
- Never store secrets, tokens, or passwords in memory (`secret` sensitivity is blocked).
- Update `Readme.md` if any usage changes, and document implemented work in `implementation_done.md`.
