import { mcpServerOf, TOOL_FAILURE_RATE_MIN_CALLS } from '@oppenheimer/shared';
import type { AnalyticsSourceName } from './analytics-report.policy';

/** One project's calls of one tool in one day, from the sessions' meter. */
export interface SessionToolDayRow {
  projectId: string;
  day: string;
  tool: string;
  calls: number;
  /** Null when the agent did not say which calls failed. */
  errors: number | null;
}

/** The bots' calls of one tool in one day, from their ledger. */
export interface BotToolDayRow {
  day: string;
  tool: string;
  calls: number;
  errors: number;
}

/** One range's rows; `bots` null when they are left out, as from a project's read. */
export interface ToolRows {
  sessions: readonly SessionToolDayRow[];
  bots: readonly BotToolDayRow[] | null;
}

export interface ToolCalls {
  calls: number;
  /** Null when none of the calls' agents said which failed. */
  errors: number | null;
  /** The calls whose agent said whether they failed: what a failure rate divides by. */
  measuredCalls: number;
}

export interface ToolRow extends ToolCalls {
  source: AnalyticsSourceName;
  tool: string;
  /** The MCP server of an agent's `mcp__server__tool`; null for an agent's own tools and every bot's. */
  server: string | null;
  callsByDay: number[];
  errorsByDay: number[];
  /** Calls in the range of the same length before. */
  previousCalls: number;
}

/** A tool ranked by the share of its reported calls that failed, 0 to 1. */
export interface FailingToolRow extends ToolRow {
  /** Never null here: a tool no agent reported on has no rate. */
  errors: number;
  /** Unrounded, so ranking never ties on a rounded figure; the response rounds it. */
  rate: number;
}

export interface ServerRow extends ToolCalls {
  server: string;
  tools: number;
  callsByDay: number[];
}

export interface ToolReport {
  totals: ToolCalls & {
    tools: number;
    /** Tools called in the range and not in the one before. */
    newTools: number;
    previousCalls: number;
  };
  bySource: { sessions: ToolCalls; bots: ToolCalls | null };
  callsByDay: { sessions: number[]; bots: number[] | null };
  errorsByDay: number[];
  /** Every tool, most calls first, then by name and source, so a row sits on one page. */
  tools: ToolRow[];
  /** The tools that grew most against the range before, the new ones among them. */
  grown: ToolRow[];
  /** The tools that failed most often, of those with enough reported calls. */
  failing: FailingToolRow[];
  servers: ServerRow[];
}

/** How many rows each of the Tools page's ranked lists holds. */
export const TOOL_RANKED_ROWS = 8;

const byName = (a: ToolRow, b: ToolRow) =>
  a.tool.localeCompare(b.tool) || a.source.localeCompare(b.source);

/** The tools whose calls grew most against the range before; a new tool grew by all its calls. */
export function grownTools(tools: readonly ToolRow[], limit: number): ToolRow[] {
  const growth = (row: ToolRow) => row.calls - row.previousCalls;
  return tools
    .filter((row) => growth(row) > 0)
    .sort((a, b) => growth(b) - growth(a) || byName(a, b))
    .slice(0, limit);
}

/**
 * Tools by the share of their reported calls that failed. A tool no agent
 * reported on has no rate, and one with too few reported calls is noise, so
 * neither is ranked. The rate divides by the reported calls, not every call.
 */
export function failingTools(tools: readonly ToolRow[], limit: number): FailingToolRow[] {
  return tools
    .flatMap((row) =>
      row.errors !== null && row.errors > 0 && row.measuredCalls >= TOOL_FAILURE_RATE_MIN_CALLS
        ? [{ ...row, errors: row.errors, rate: row.errors / row.measuredCalls }]
        : [],
    )
    .sort((a, b) => b.rate - a.rate || b.calls - a.calls || byName(a, b))
    .slice(0, limit);
}

/**
 * The range's tool calls by tool, MCP server, source and day, each tool
 * against the range before. A bot's tools are its own and recorded bare, so a
 * bot's tool keeps its own row, under no server, even beside an agent's tool
 * of the same name. A project's read counts its sessions only.
 */
export function toolReport(
  current: ToolRows,
  previous: ToolRows,
  days: readonly string[],
  projectId: string | null,
): ToolReport {
  const dayIndex = new Map(days.map((day, i) => [day, i]));
  const zeros = () => days.map(() => 0);
  const inProject = (row: SessionToolDayRow) => projectId === null || row.projectId === projectId;
  const keyOf = (source: AnalyticsSourceName, tool: string) => `${source}\u0000${tool}`;

  const tools = new Map<string, ToolRow>();
  const add = (source: AnalyticsSourceName, row: BotToolDayRow | SessionToolDayRow) => {
    const key = keyOf(source, row.tool);
    let tool = tools.get(key);
    if (!tool) {
      tool = {
        source,
        tool: row.tool,
        server: source === 'sessions' ? mcpServerOf(row.tool) : null,
        calls: 0,
        errors: null,
        measuredCalls: 0,
        callsByDay: zeros(),
        errorsByDay: zeros(),
        previousCalls: 0,
      };
      tools.set(key, tool);
    }
    tool.calls += row.calls;
    if (row.errors !== null) {
      tool.errors = (tool.errors ?? 0) + row.errors;
      tool.measuredCalls += row.calls;
    }
    const i = dayIndex.get(row.day);
    if (i === undefined) return;
    tool.callsByDay[i] = (tool.callsByDay[i] ?? 0) + row.calls;
    tool.errorsByDay[i] = (tool.errorsByDay[i] ?? 0) + (row.errors ?? 0);
  };
  for (const row of current.sessions.filter(inProject)) add('sessions', row);
  for (const row of current.bots ?? []) add('bots', row);

  const before = new Map<string, number>();
  const counted = (source: AnalyticsSourceName, row: { tool: string; calls: number }) => {
    const key = keyOf(source, row.tool);
    before.set(key, (before.get(key) ?? 0) + row.calls);
  };
  for (const row of previous.sessions.filter(inProject)) counted('sessions', row);
  for (const row of previous.bots ?? []) counted('bots', row);
  for (const [key, tool] of tools) tool.previousCalls = before.get(key) ?? 0;

  const rows = [...tools.values()].sort((a, b) => b.calls - a.calls || byName(a, b));
  const sum = (list: readonly ToolCalls[]): ToolCalls => ({
    calls: list.reduce((total, row) => total + row.calls, 0),
    errors: list.some((row) => row.errors !== null)
      ? list.reduce((total, row) => total + (row.errors ?? 0), 0)
      : null,
    measuredCalls: list.reduce((total, row) => total + row.measuredCalls, 0),
  });
  const ofSource = (source: AnalyticsSourceName) => rows.filter((row) => row.source === source);
  const byDay = (list: readonly ToolRow[], pick: (row: ToolRow) => number[]) =>
    days.map((_, i) => list.reduce((total, row) => total + (pick(row)[i] ?? 0), 0));

  const servers = new Map<string, ServerRow>();
  for (const row of rows) {
    if (row.server === null) continue;
    const server = servers.get(row.server) ?? {
      server: row.server,
      calls: 0,
      errors: null,
      measuredCalls: 0,
      tools: 0,
      callsByDay: zeros(),
    };
    server.calls += row.calls;
    if (row.errors !== null) server.errors = (server.errors ?? 0) + row.errors;
    server.measuredCalls += row.measuredCalls;
    server.tools += 1;
    server.callsByDay = server.callsByDay.map((calls, i) => calls + (row.callsByDay[i] ?? 0));
    servers.set(row.server, server);
  }

  return {
    totals: {
      ...sum(rows),
      tools: rows.length,
      newTools: rows.filter((row) => row.previousCalls === 0).length,
      previousCalls: [...before.values()].reduce((total, calls) => total + calls, 0),
    },
    bySource: {
      sessions: sum(ofSource('sessions')),
      bots: current.bots ? sum(ofSource('bots')) : null,
    },
    callsByDay: {
      sessions: byDay(ofSource('sessions'), (row) => row.callsByDay),
      bots: current.bots ? byDay(ofSource('bots'), (row) => row.callsByDay) : null,
    },
    errorsByDay: byDay(rows, (row) => row.errorsByDay),
    tools: rows,
    grown: grownTools(rows, TOOL_RANKED_ROWS),
    failing: failingTools(rows, TOOL_RANKED_ROWS),
    servers: [...servers.values()].sort(
      (a, b) => b.calls - a.calls || a.server.localeCompare(b.server),
    ),
  };
}
