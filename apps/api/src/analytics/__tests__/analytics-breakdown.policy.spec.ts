import type { ProjectId, SessionId, TaskId } from '@oppenheimer/shared';
/**
 * The breakdown's order and paging: every session that counted lands on
 * exactly one page, past the 500 the overview once cut its list at, and a
 * page past the end answers the last one. The reads behind it are the
 * sessions module's integration suite.
 */
import { describe, expect, it } from 'vitest';
import { testId } from '../../__tests__/ids.spec-support';
import {
  breakdownPage,
  breakdownRows,
  isPageOfSessions,
} from '../domain/analytics-breakdown.policy';
import type { AnalyticsSessionRow } from '../domain/analytics-report.policy';

const session = (
  sessionId: SessionId,
  projectId: ProjectId,
  attendedSeconds: number,
  costUsd: string | null = '0',
): AnalyticsSessionRow => ({
  sessionId,
  projectId,
  attendedSeconds,
  openSeconds: attendedSeconds,
  tokens: 0,
  costUsd,
  unpricedTokens: 0,
  fiveHourPercent: null,
  sevenDayPercent: null,
  toolCalls: 0,
});

const ids = (rows: { id: string }[]) => rows.map((row) => row.id);

describe('breakdownRows', () => {
  it('lists every session, most attended, then most expensive, then by id', () => {
    const rows = breakdownRows(
      'sessions',
      [
        session(testId('c'), testId('p'), 60, '1'),
        session(testId('b'), testId('p'), 60, '2'),
        session(testId('a'), testId('p'), 60, '1'),
        session(testId('d'), testId('p'), 120),
      ],
      new Map(),
    );
    expect(ids(rows)).toEqual(['d', 'b', 'a', 'c']);
    expect(rows[0]).toMatchObject({ projectId: 'p', sessions: 1 });
  });

  it('rolls sessions up by project, each project row naming itself', () => {
    const rows = breakdownRows(
      'projects',
      [
        session(testId('a'), testId('web'), 60),
        session(testId('b'), testId('web'), 30),
        session(testId('c'), testId('mobile'), 120),
      ],
      new Map(),
    );
    expect(rows).toMatchObject([
      { id: 'mobile', projectId: 'mobile', sessions: 1, attendedSeconds: 120 },
      { id: 'web', projectId: 'web', sessions: 2, attendedSeconds: 90 },
    ]);
  });

  it('counts a session in each task that holds it, and leaves out sessions no task holds', () => {
    const rows = breakdownRows(
      'tasks',
      [
        session(testId('a'), testId('web'), 60),
        session(testId('b'), testId('web'), 30),
        session(testId('c'), testId('web'), 500),
      ],
      new Map<SessionId, TaskId[]>([
        [testId('a'), [testId('t1'), testId('t2')]],
        [testId('b'), [testId('t2')]],
      ]),
    );
    expect(rows).toMatchObject([
      { id: 't2', projectId: null, sessions: 2, attendedSeconds: 90 },
      { id: 't1', projectId: null, sessions: 1, attendedSeconds: 60 },
    ]);
  });
});

describe('breakdownPage', () => {
  // 600 sessions: past the 500 the overview once cut its list at.
  const rows = breakdownRows(
    'sessions',
    Array.from({ length: 600 }, (_, i) =>
      session(testId(`s${String(i).padStart(3, '0')}`), testId('p'), 600 - i),
    ),
    new Map(),
  );

  it('answers the page asked for and the total of every row', () => {
    const page = breakdownPage(rows, 51, 10);
    expect(page).toMatchObject({ total: 600, page: 51, limit: 10 });
    expect(ids(page.rows)).toEqual(ids(rows.slice(500, 510)));
  });

  it('puts every row on exactly one page', () => {
    const seen = Array.from({ length: 60 }, (_, i) =>
      ids(breakdownPage(rows, i + 1, 10).rows),
    ).flat();
    expect(new Set(seen).size).toBe(600);
    expect(seen).toEqual(ids(rows));
  });

  it('answers the last page for a page past the end', () => {
    const page = breakdownPage(rows.slice(0, 25), 9, 10);
    expect(page.page).toBe(3);
    expect(page.rows).toHaveLength(5);
  });

  it('answers an empty first page when nothing counted', () => {
    expect(breakdownPage([], 4, 10)).toEqual({ rows: [], total: 0, page: 1, limit: 10 });
  });
});

describe('isPageOfSessions', () => {
  // A yes for another group looks up a task's or a project's id as a session's name.
  it.each([
    ['sessions', true],
    ['tasks', false],
    ['projects', false],
  ] as const)('answers for a page grouped by %s: %s', (group, expected) => {
    const rows = breakdownRows(
      group,
      [session(testId('a'), testId('p'), 60)],
      new Map<SessionId, TaskId[]>([[testId('a'), [testId('t1')]]]),
    );
    expect(isPageOfSessions(group, breakdownPage(rows, 1, 10))).toBe(expected);
  });
});
