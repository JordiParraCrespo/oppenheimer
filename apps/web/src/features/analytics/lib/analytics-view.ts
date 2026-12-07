import type { Analytics, AnalyticsSource } from '@oppenheimer/frontend-consumer';
import type { TFunction } from 'i18next';

/** A part of a whole, in whole percent; 0 when the whole is 0. */
export function shareOf(part: number, whole: number): number {
  return whole > 0 ? Math.round((part / whole) * 100) : 0;
}

/** Whether the range measured anything at all: time, tokens or tool calls. */
export function measuredAnything(data: Analytics): boolean {
  const { totals } = data;
  return totals.openSeconds > 0 || totals.tokens > 0 || totals.toolCalls > 0;
}

/**
 * The name an MCP tool is shown by: agents report it as
 * `mcp__<server>__<tool>`, and the server is drawn beside it. Anything after
 * the server, `__` included, is the tool's own name.
 */
export function toolNameOf(tool: string): string {
  const parts = tool.split('__');
  return parts[0] === 'mcp' && parts.length > 2 ? parts.slice(2).join('__') : tool;
}

/**
 * A tool as a row names it: an agent's MCP tool with its server, a bot's own
 * tool marked as a bot's, so a bot's `remember` is not read as an agent's.
 */
export function toolLabelOf(
  row: { source: AnalyticsSource; tool: string; server: string | null },
  t: TFunction,
): string {
  if (row.source === 'bots') return t('analytics.ai.botTool', { tool: row.tool });
  return row.server
    ? t('analytics.tools.server', { tool: toolNameOf(row.tool), server: row.server })
    : row.tool;
}
