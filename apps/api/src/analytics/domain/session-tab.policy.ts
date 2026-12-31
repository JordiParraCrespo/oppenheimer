import type { AnalyticsBreakdownGroup, ProjectId, SessionId, TaskId } from '@oppenheimer/shared';
import type { SessionActivityRow } from '../../sessions/domain/activity/session-activity.policy';
import { sumCosts } from '../../sessions/domain/usage/session-cost.policy';
import type { AnalyticsSessionRow } from './analytics-report.policy';

/** A session's row on the Sessions tab: its activity, your time on it, its cost, the tasks holding it. */
export interface SessionTabRow extends SessionActivityRow {
  attendedSeconds: number;
  /** Null when the meter reported no tokens for it, or none of its models has a price; else exact dollars. */
  costUsd: string | null;
  taskIds: TaskId[];
}

/** Session rows summed by what holds them. */
export interface SessionTabGroup {
  sessions: number;
  durationSeconds: number;
  /** Null when no session in the group was measured. */
  workingSeconds: number | null;
  blockedSeconds: number | null;
  restarts: number;
  pullsFollowed: number;
  attendedSeconds: number;
  costUsd: string | null;
}

/** One row of the tab's table: a session, a task or a project, and its figures. */
export interface SessionTabBreakdownRow extends SessionTabGroup {
  /** The session's, task's or project's id. */
  id: SessionId | TaskId | ProjectId;
  /** The session's project, or the project the row is; null for a task, which spans them. */
  projectId: ProjectId | null;
}

/** Waited on you first, then working, then by id, so a row sits on one page and one only. */
const byWaited = (
  a: { id: string; blockedSeconds: number | null; workingSeconds: number | null },
  b: { id: string; blockedSeconds: number | null; workingSeconds: number | null },
) =>
  (b.blockedSeconds ?? -1) - (a.blockedSeconds ?? -1) ||
  (b.workingSeconds ?? -1) - (a.workingSeconds ?? -1) ||
  a.id.localeCompare(b.id);

/**
 * The tab's rows: each session's activity with your attended time and its
 * cost from the AI read's own per-session figures. A session the meter
 * reported nothing for has no cost, not a cost of 0: a cloud session is not
 * metered. Waited on you first, then working, so the rows that kept agents
 * waiting lead.
 */
export function sessionTabRows(
  activity: readonly SessionActivityRow[],
  measured: readonly AnalyticsSessionRow[],
  taskIdsOf: ReadonlyMap<SessionId, TaskId[]>,
): SessionTabRow[] {
  const bySession = new Map(measured.map((row) => [row.sessionId, row]));
  return activity
    .map((row) => {
      const figures = bySession.get(row.sessionId);
      return {
        ...row,
        attendedSeconds: figures?.attendedSeconds ?? 0,
        costUsd: figures && figures.tokens > 0 ? figures.costUsd : null,
        taskIds: taskIdsOf.get(row.sessionId) ?? [],
      };
    })
    .sort((a, b) => byWaited({ ...a, id: a.sessionId }, { ...b, id: b.sessionId }));
}

/**
 * The tab's table grouped as asked, the rows that kept agents waiting on you
 * first. A session in two tasks counts in both, so the task rows are not a
 * split of the whole; a session in no task is in no task row.
 */
export function sessionTabBreakdown(
  group: AnalyticsBreakdownGroup,
  rows: readonly SessionTabRow[],
): SessionTabBreakdownRow[] {
  if (group === 'sessions') {
    return rows
      .map((row) => ({ ...sumGroup([row]), id: row.sessionId, projectId: row.projectId }))
      .sort(byWaited);
  }
  if (group === 'projects') {
    return [...rollUpSessionTab(rows, (row) => [row.projectId])]
      .map(([id, figures]) => ({ ...figures, id, projectId: id }))
      .sort(byWaited);
  }
  return [...rollUpSessionTab(rows, (row) => row.taskIds)]
    .map(([id, figures]) => ({ ...figures, id, projectId: null }))
    .sort(byWaited);
}

/**
 * Rows rolled up by what holds them (a project, a task). A session in two
 * tasks counts in both, so groups are not a split of the whole; a pull
 * request two sessions followed counts once.
 */
export function rollUpSessionTab<Group extends string>(
  rows: readonly SessionTabRow[],
  groupsOf: (row: SessionTabRow) => readonly Group[],
): Map<Group, SessionTabGroup> {
  const members = new Map<Group, SessionTabRow[]>();
  for (const row of rows) {
    for (const group of new Set(groupsOf(row))) {
      const list = members.get(group);
      if (list) list.push(row);
      else members.set(group, [row]);
    }
  }
  return new Map([...members].map(([group, list]) => [group, sumGroup(list)]));
}

/** The range's counts over every row: time only over the sessions measured, null when none was. */
export function sessionTabTotals(rows: readonly SessionTabRow[]) {
  const known = (pick: (row: SessionTabRow) => number | null) => knownSum(rows.map(pick));
  return {
    sessions: rows.length,
    started: rows.filter((row) => row.started).length,
    failedStarts: rows.reduce((sum, row) => sum + row.failedStarts, 0),
    restarts: rows.reduce((sum, row) => sum + row.restarts, 0),
    measuredSessions: rows.filter((row) => row.workingSeconds !== null).length,
    workingSeconds: known((row) => row.workingSeconds),
    blockedSeconds: known((row) => row.blockedSeconds),
    idleSeconds: known((row) => row.idleSeconds),
    pullsFollowed: new Set(rows.flatMap((row) => row.pulls)).size,
  };
}

/** Sessions per task, over the tasks holding any of `rows`; null when no task holds one. */
export function sessionsPerTask(rows: readonly SessionTabRow[]): {
  value: number | null;
  tasks: number;
} {
  const tasks = new Set(rows.flatMap((row) => row.taskIds));
  if (tasks.size === 0) return { value: null, tasks: 0 };
  const held = rows.reduce((sum, row) => sum + new Set(row.taskIds).size, 0);
  return { value: held / tasks.size, tasks: tasks.size };
}

/** The sum of the values that are known; null when none is. */
function knownSum(values: readonly (number | null)[]): number | null {
  const known = values.filter((value): value is number => value !== null);
  return known.length === 0 ? null : known.reduce((sum, value) => sum + value, 0);
}

function sumGroup(rows: readonly SessionTabRow[]): SessionTabGroup {
  const known = (pick: (row: SessionTabRow) => number | null) => knownSum(rows.map(pick));
  const costs = rows.map((row) => row.costUsd).filter((cost) => cost !== null);
  return {
    sessions: rows.length,
    durationSeconds: rows.reduce((sum, row) => sum + row.durationSeconds, 0),
    workingSeconds: known((row) => row.workingSeconds),
    blockedSeconds: known((row) => row.blockedSeconds),
    restarts: rows.reduce((sum, row) => sum + row.restarts, 0),
    pullsFollowed: new Set(rows.flatMap((row) => row.pulls)).size,
    attendedSeconds: rows.reduce((sum, row) => sum + row.attendedSeconds, 0),
    costUsd: costs.length === 0 ? null : sumCosts(costs),
  };
}
