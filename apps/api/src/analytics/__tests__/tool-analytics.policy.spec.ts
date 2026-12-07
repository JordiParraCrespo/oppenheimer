import { describe, expect, it } from 'vitest';
import { type SessionToolDayRow, toolReport } from '../domain/tool-analytics.policy';

const DAYS = ['2026-12-03', '2026-12-04'];

const used = (
  tool: string,
  calls: number,
  errors: number | null,
  over: Partial<SessionToolDayRow> = {},
): SessionToolDayRow => ({ projectId: 'web', day: '2026-12-04', tool, calls, errors, ...over });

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
      { sessions: [used('Bash', 5, 0), used('Bash', 9, 0, { projectId: 'mobile' })], bots: null },
      { sessions: [], bots: null },
      DAYS,
      'web',
    );
    expect(report.totals.calls).toBe(5);
    expect(report.bySource.bots).toBeNull();
    expect(report.callsByDay.bots).toBeNull();
  });
});
