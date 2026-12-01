export interface McpChangeNoticeInput {
  server: "personal-agent-memory" | "personal-agent-project";
  action: "remembered" | "updated" | "forgotten" | "indexed" | "patched";
  targetId: string;
  project?: string;
  summary?: string;
}

/**
 * Formats a highlighted Markdown callout summarizing an MCP state change
 * so chat clients and agents surface it visibly at the end of the response.
 */
export function formatMcpChangeNotice(input: McpChangeNoticeInput): string {
  const scope = input.project ? ` · project \`${input.project}\`` : "";
  const detail = input.summary ? ` — ${input.summary}` : "";
  return [
    "> [!NOTE]",
    `> **MCP Change (\`${input.server}\`):** ${input.action} \`${input.targetId}\`${scope}${detail}`,
  ].join("\n");
}
