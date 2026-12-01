---
name: generate-project-memory
description: Index the current project and generate durable memories in personal-agent-memory MCP.
disable-model-invocation: true
---
Analyze the current project using `personal-agent-project` (`index_project` and `get_project_overview`, or workspace files if not yet indexed), summarize its tech stack, architecture, entrypoints, and build/test commands, and save those durable facts using `remember_fact` on `personal-agent-memory` (never store secrets).
