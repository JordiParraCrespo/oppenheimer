import type { SessionId, TaskId } from '@oppenheimer/shared';
import { testId } from '../../__tests__/ids.spec-support';
import type { SessionActivityRow } from '../../sessions/domain/activity/session-activity.policy';
import { breakdownPage } from '../domain/analytics-breakdown.policy';
import type { AnalyticsSessionRow } from '../domain/analytics-report.policy';
import {
  rollUpSessionTab,
  sessionsPerTask,
  sessionTabBreakdown,
  sessionTabRows,
  sessionTabTotals,
} from '../domain/session-tab.policy';

const activity = (
  sessionId: SessionId,
  over: Partial<SessionActivityRow> = {},
): SessionActivityRow => ({
  sessionId,
  projectId: testId('p1'),
  hostId: testId('h1'),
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
  sessionId: SessionId,
  tokens: number,
  costUsd: string | null,
): AnalyticsSessionRow => ({
  sessionId,
  projectId: testId('p1'),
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
      [activity(testId('metered')), activity(testId('cloud'), { hostId: null, place: 'cloud' })],
      [measured(testId('metered'), 1000, '0.5')],
      new Map(),
    );
    expect(Object.fromEntries(rows.map((row) => [row.sessionId, row.costUsd]))).toEqual({
      metered: '0.5',
      cloud: null,
    });
    expect(rows.find((row) => row.sessionId === 'cloud')?.attendedSeconds).toBe(0);
  });

  it('sums time over the measured sessions only, and a pull request followed twice once', () => {
    const rows = sessionTabRows(
      [
        activity(testId('a'), { pulls: ['1#2'] }),
        activity(testId('b'), { pulls: ['1#2', '1#3'] }),
        activity(testId('c'), { workingSeconds: null, blockedSeconds: null, idleSeconds: null }),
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
      sessionTabTotals(
        sessionTabRows([activity(testId('c'), { workingSeconds: null })], [], new Map()),
      ).workingSeconds,
    ).toBeNull();
  });

  it('counts sessions per task over the tasks holding them, a session in two tasks in both', () => {
    const rows = sessionTabRows(
      [activity(testId('a')), activity(testId('b')), activity(testId('c'))],
      [],
      new Map<SessionId, TaskId[]>([
        [testId('a'), [testId('t1')]],
        [testId('b'), [testId('t1'), testId('t2')]],
      ]),
    );
    expect(sessionsPerTask(rows)).toEqual({ value: 1.5, tasks: 2 });
    expect(rollUpSessionTab(rows, (row) => row.taskIds).get(testId('t1'))?.sessions).toBe(2);
    expect(sessionsPerTask(sessionTabRows([activity(testId('a'))], [], new Map()))).toEqual({
      value: null,
      tasks: 0,
    });
  });
});

/**
 * The Sessions tab's table, paged on the API. Regression: groups listed in
 * the order their first session happened to come, so a row could move
 * between pages from one read to the next; the browser sliced a list capped
 * at 500 sessions, so the rest were on no page.
 */
describe('Sessions tab table', () => {
  const rows = sessionTabRows(
    [
      activity(testId('a'), { projectId: testId('p1'), blockedSeconds: 10, workingSeconds: 100 }),
      activity(testId('b'), { projectId: testId('p2'), blockedSeconds: 50, workingSeconds: 10 }),
      activity(testId('c'), {
        projectId: testId('p2'),
        blockedSeconds: null,
        workingSeconds: null,
      }),
      activity(testId('d'), { projectId: testId('p3'), blockedSeconds: 10, workingSeconds: 100 }),
    ],
    [],
    new Map<SessionId, TaskId[]>([
      [testId('a'), [testId('t1')]],
      [testId('b'), [testId('t1'), testId('t2')]],
    ]),
  );

  it('orders sessions by time waited on you, then working, then by id, unmeasured last', () => {
    expect(sessionTabBreakdown('sessions', rows).map((row) => row.id)).toEqual([
      'b',
      'a',
      'd',
      'c',
    ]);
    expect(sessionTabBreakdown('sessions', rows)[0]).toMatchObject({
      id: 'b',
      projectId: 'p2',
      sessions: 1,
    });
  });

  it('rolls projects and tasks up the same way, a session in two tasks in both', () => {
    expect(
      sessionTabBreakdown('projects', rows).map((row) => [row.id, row.projectId, row.sessions]),
    ).toEqual([
      ['p2', 'p2', 2],
      ['p1', 'p1', 1],
      ['p3', 'p3', 1],
    ]);
    expect(
      sessionTabBreakdown('tasks', rows).map((row) => [row.id, row.projectId, row.sessions]),
    ).toEqual([
      ['t1', null, 2],
      ['t2', null, 1],
    ]);
  });

  it('puts every row on exactly one page, and answers the last page past the end', () => {
    const all = sessionTabBreakdown('sessions', rows);
    const pages = [1, 2].map((page) => breakdownPage(all, page, 3).rows.map((row) => row.id));
    expect(pages.flat()).toEqual(all.map((row) => row.id));
    expect(breakdownPage(all, 9, 3)).toMatchObject({ page: 2, total: 4, limit: 3 });
  });
});
