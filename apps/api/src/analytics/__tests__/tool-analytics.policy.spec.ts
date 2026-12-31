import { TOOL_RANKED_ROWS } from '@oppenheimer/shared';
import { describe, expect, it } from 'vitest';
import { testId } from '../../__tests__/ids.spec-support';
import { breakdownPage } from '../domain/analytics-breakdown.policy';
import {
  failingTools,
  grownTools,
  type SessionToolDayRow,
  type ToolRow,
  toolReport,
} from '../domain/tool-analytics.policy';

const DAYS = ['2026-12-03', '2026-12-04'];

const used = (
  tool: string,
  calls: number,
  errors: number | null,
  over: Partial<SessionToolDayRow> = {},
): SessionToolDayRow => ({
  projectId: testId('web'),
  day: '2026-12-04',
  tool,
  calls,
  errors,
  ...over,
});

describe('toolReport', () => {
  // "Appeared" is a tool with no calls in the range before; one that grew
  // keeps its previous count to compare with.
  it('reads each tool against the range before, and counts the tools that appeared', () => {
    const report = toolReport(
      { sessions: [used('Bash', 5, 1), used('mcp__github__create_issue', 2, 0)], bots: [] },
      { sessions: [used('Bash', 3, 0, { day: '2026-12-01' })], bots: [] },
      DAYS,
      null,
    );
    expect(report.tools.map((row) => [row.tool, row.previousCalls])).toEqual([
      ['Bash', 3],
      ['mcp__github__create_issue', 0],
    ]);
    expect(report.totals).toMatchObject({ calls: 7, tools: 2, newTools: 1, previousCalls: 3 });
    expect(report.servers).toEqual([
      { server: 'github', calls: 2, errors: 0, measuredCalls: 2, tools: 1, callsByDay: [0, 2] },
    ]);
  });

  // A bot's tool is its own, bare: it keeps its row under no server, beside
  // an agent's tool of the same name, and the day's calls split by source.
  it("keeps a bot's tool apart from an agent's of the same name, and splits each day by source", () => {
    const report = toolReport(
      {
        sessions: [used('remember', 2, null, { day: '2026-12-03' })],
        bots: [{ day: '2026-12-04', tool: 'remember', calls: 4, errors: 1 }],
      },
      { sessions: [], bots: [] },
      DAYS,
      null,
    );
    expect(report.tools.map((row) => [row.source, row.tool, row.server])).toEqual([
      ['bots', 'remember', null],
      ['sessions', 'remember', null],
    ]);
    expect(report.callsByDay).toEqual({ sessions: [2, 0], bots: [0, 4] });
    expect(report.bySource).toEqual({
      sessions: { calls: 2, errors: null, measuredCalls: 0 },
      bots: { calls: 4, errors: 1, measuredCalls: 4 },
    });
  });

  // Not measured is not zero: an agent that never says which calls failed
  // leaves its failures unknown. Regression: summing nulls as 0 drew a 0%
  // failure rate for a tool nobody reported on.
  it('leaves failures unknown when no agent reported them', () => {
    const report = toolReport(
      { sessions: [used('Read', 9, null)], bots: null },
      { sessions: [], bots: null },
      DAYS,
      null,
    );
    expect(report.tools[0]?.errors).toBeNull();
    expect(report.totals.errors).toBeNull();
  });

  // One bot call failed beside 99 session calls nobody reported on: the rate
  // is one of one measured, not one of a hundred. Regression: the unmeasured
  // calls were counted as successes in the failure rate's denominator.
  it('counts only the calls whose outcome was reported as measured', () => {
    const report = toolReport(
      {
        sessions: [used('remember', 99, null)],
        bots: [{ day: '2026-12-04', tool: 'remember', calls: 1, errors: 1 }],
      },
      { sessions: [], bots: [] },
      DAYS,
      null,
    );
    expect(report.totals).toMatchObject({ calls: 100, errors: 1, measuredCalls: 1 });
  });

  // Bots have no project: a project's read counts its own sessions and says
  // the bots are out with a null source, not a zero one.
  it("counts only the picked project's sessions and leaves the bots out", () => {
    const report = toolReport(
      {
        sessions: [used('Bash', 5, 0), used('Bash', 9, 0, { projectId: testId('mobile') })],
        bots: null,
      },
      { sessions: [], bots: null },
      DAYS,
      testId('web'),
    );
    expect(report.totals.calls).toBe(5);
    expect(report.bySource.bots).toBeNull();
    expect(report.callsByDay.bots).toBeNull();
  });
});

const tool = (
  name: string,
  calls: number,
  previousCalls: number,
  errors: number | null,
  measuredCalls = errors === null ? 0 : calls,
): ToolRow => ({
  source: 'sessions',
  tool: name,
  server: null,
  calls,
  errors,
  measuredCalls,
  previousCalls,
  callsByDay: [],
  errorsByDay: [],
});

describe('the Tools page lists', () => {
  it('ranks tools by how much they grew, a new one by all its calls', () => {
    const grown = grownTools(
      [tool('Read', 10, 9, 0), tool('Bash', 6, 0, 0), tool('Edit', 1, 3, 0)],
      5,
    );
    expect(grown.map((row) => row.tool)).toEqual(['Bash', 'Read']);
  });

  // A tool nobody reported failures for has no rate, and one failure in two
  // calls is noise: neither is ranked.
  it('ranks failure rates only for tools with reported failures and enough calls', () => {
    const failing = failingTools(
      [
        tool('Bash', 10, 0, 5),
        tool('Read', 9, 0, null),
        tool('Edit', 2, 0, 1),
        tool('Grep', 20, 0, 2),
      ],
      5,
    );
    expect(failing.map((row) => [row.tool, row.rate])).toEqual([
      ['Bash', 0.5],
      ['Grep', 0.1],
    ]);
  });

  // 3 of the 6 calls that were reported failed; the other 94 said nothing.
  // Regression: dividing by every call ranked it at 3%, under healthier tools.
  it('divides a failure rate by the calls whose outcome was reported', () => {
    const [failing] = failingTools([tool('Bash', 100, 0, 3, 6)], 5);
    expect(failing?.rate).toBe(0.5);
  });

  // The lists are ranked over every tool the range called, not over the
  // table's page: the console no longer receives the whole list to rank.
  it('ranks over every tool in the report and keeps the top eight', () => {
    const report = toolReport(
      {
        sessions: Array.from({ length: 12 }, (_, i) =>
          used(`tool_${String(i).padStart(2, '0')}`, 10 + i, i),
        ),
        bots: [],
      },
      { sessions: [], bots: [] },
      DAYS,
      null,
    );
    expect(report.grown).toHaveLength(TOOL_RANKED_ROWS);
    expect(report.grown[0]?.tool).toBe('tool_11');
    expect(report.failing).toHaveLength(TOOL_RANKED_ROWS);
    expect(report.failing.map((row) => row.tool)).toEqual(
      ['11', '10', '09', '08', '07', '06', '05', '04'].map((n) => `tool_${n}`),
    );
  });
});

describe("the Tools page's table", () => {
  // Ties on calls fall to the name, then the source, so a tool sits on one
  // page: a bot's and an agent's tool of the same name are two rows.
  it('puts every tool on exactly one page, most calls first', () => {
    const report = toolReport(
      {
        sessions: Array.from({ length: 23 }, (_, i) => used(`t${i % 7}_${i}`, 1 + (i % 3), 0)),
        bots: [{ day: '2026-12-04', tool: 't0_0', calls: 1, errors: 0 }],
      },
      { sessions: [], bots: [] },
      DAYS,
      null,
    );
    const pages = [1, 2, 3].map((page) => breakdownPage(report.tools, page, 10));
    const keys = pages.flatMap((page) => page.rows.map((row) => `${row.source}:${row.tool}`));
    expect(pages[0]?.total).toBe(24);
    expect(new Set(keys).size).toBe(24);
    const calls = pages.flatMap((page) => page.rows.map((row) => row.calls));
    expect(calls).toEqual([...calls].sort((a, b) => b - a));
    expect(keys.indexOf('bots:t0_0') + 1).toBe(keys.indexOf('sessions:t0_0'));
  });

  it('answers the last page for a page past the end', () => {
    const report = toolReport(
      { sessions: Array.from({ length: 25 }, (_, i) => used(`t${i}`, 1, 0)), bots: [] },
      { sessions: [], bots: [] },
      DAYS,
      null,
    );
    const page = breakdownPage(report.tools, 9, 10);
    expect(page).toMatchObject({ page: 3, total: 25 });
    expect(page.rows).toHaveLength(5);
  });
});
