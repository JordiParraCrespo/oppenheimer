import type { SessionActivityRow } from '../../sessions/domain/session-activity.policy';
import type { AnalyticsSessionRow } from '../domain/analytics-report.policy';
import {
  rollUpSessionTab,
  sessionsPerTask,
  sessionTabRows,
  sessionTabTotals,
} from '../domain/session-tab.policy';

const activity = (
  sessionId: string,
  over: Partial<SessionActivityRow> = {},
): SessionActivityRow => ({
  sessionId,
  projectId: 'p1',
  hostId: 'h1',
  agent: 'claude-code',
  place: 'worktree',
  origin: 'person',
  started: true,
  failedStarts: 0,
  restarts: 0,
  pulls: [],
  durationSeconds: 3600,
  workingSeconds: 600,
  blockedSeconds: 60,
  idleSeconds: 0,
  ...over,
});

const measured = (
  sessionId: string,
  tokens: number,
  costUsd: number | null,
): AnalyticsSessionRow => ({
  sessionId,
  projectId: 'p1',
  attendedSeconds: 120,
  openSeconds: 300,
  tokens,
  costUsd,
  unpricedTokens: 0,
  fiveHourPercent: null,
  sevenDayPercent: null,
  toolCalls: 0,
});

/**
 * The Sessions tab's rows and sums. Regression: a session nobody metered
 * drawn as costing $0, a session no agent state was seen for summed as zero
 * working time, a pull request two sessions followed counted twice.
 */
describe('the Sessions tab rows', () => {
  it('leaves the cost of a session the meter reported nothing for unknown, not 0', () => {
    const rows = sessionTabRows(
      [activity('metered'), activity('cloud', { hostId: null, place: 'cloud' })],
      [measured('metered', 1000, 0.5)],
      new Map(),
    );
    expect(Object.fromEntries(rows.map((row) => [row.sessionId, row.costUsd]))).toEqual({
      metered: 0.5,
      cloud: null,
    });
    expect(rows.find((row) => row.sessionId === 'cloud')?.attendedSeconds).toBe(0);
  });

  it('sums time over the measured sessions only, and a pull request followed twice once', () => {
    const rows = sessionTabRows(
      [
        activity('a', { pulls: ['1#2'] }),
        activity('b', { pulls: ['1#2', '1#3'] }),
        activity('c', { workingSeconds: null, blockedSeconds: null, idleSeconds: null }),
      ],
      [],
      new Map(),
    );
    expect(sessionTabTotals(rows)).toMatchObject({
      sessions: 3,
      measuredSessions: 2,
      workingSeconds: 1200,
      pullsFollowed: 2,
    });
    expect(
      sessionTabTotals(sessionTabRows([activity('c', { workingSeconds: null })], [], new Map()))
        .workingSeconds,
    ).toBeNull();
  });

  it('counts sessions per task over the tasks holding them, a session in two tasks in both', () => {
    const rows = sessionTabRows(
      [activity('a'), activity('b'), activity('c')],
      [],
      new Map([
        ['a', ['t1']],
        ['b', ['t1', 't2']],
      ]),
    );
    expect(sessionsPerTask(rows)).toEqual({ value: 1.5, tasks: 2 });
    expect(rollUpSessionTab(rows, (row) => row.taskIds).get('t1')?.sessions).toBe(2);
    expect(sessionsPerTask(sessionTabRows([activity('a')], [], new Map()))).toEqual({
      value: null,
      tasks: 0,
    });
  });
});
