import type { Analytics } from '@oppenheimer/frontend-consumer';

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
