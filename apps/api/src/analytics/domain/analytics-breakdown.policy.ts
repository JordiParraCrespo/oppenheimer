import type { AnalyticsBreakdownGroup, ProjectId, SessionId, TaskId } from '@oppenheimer/shared';
import { compareCosts } from '../../sessions/domain/usage/session-cost.policy';
import { type AnalyticsSessionRow, type AnalyticsTotals, rollUp } from './analytics-report.policy';

/** One row of a breakdown: a session, a task or a project, and its figures. */
export interface AnalyticsBreakdownRow extends AnalyticsTotals {
  /** The session's, task's or project's id. */
  id: SessionId | TaskId | ProjectId;
  /** The session's project, or the project the row is; null for a task, which spans them. */
  projectId: ProjectId | null;
  /** Sessions counted; 1 for a session's own row. */
  sessions: number;
}

/** One page of a breakdown, and how many rows there are in all. */
export interface AnalyticsBreakdownPage<Row = AnalyticsBreakdownRow> {
  rows: Row[];
  total: number;
  page: number;
  limit: number;
}

const byAttended = (a: AnalyticsBreakdownRow, b: AnalyticsBreakdownRow) =>
  b.attendedSeconds - a.attendedSeconds ||
  compareCosts(b.costUsd ?? '0', a.costUsd ?? '0') ||
  a.id.localeCompare(b.id);

/**
 * A range's sessions grouped as asked, most attended first, then most
 * expensive, then by id, so a row sits on one page and one only. A session in
 * two tasks counts in both, so the task rows are not a split of the total.
 */
export function breakdownRows(
  group: AnalyticsBreakdownGroup,
  sessions: readonly AnalyticsSessionRow[],
  taskIdsOf: ReadonlyMap<SessionId, readonly TaskId[]>,
): AnalyticsBreakdownRow[] {
  if (group === 'sessions') {
    return sessions
      .map(({ sessionId, ...row }) => ({ ...row, id: sessionId, sessions: 1 }))
      .sort(byAttended);
  }
  if (group === 'projects') {
    return [...rollUp(sessions, (row) => [row.projectId])]
      .map(([id, totals]) => ({ ...totals, id, projectId: id }))
      .sort(byAttended);
  }
  return [...rollUp(sessions, (row) => taskIdsOf.get(row.sessionId) ?? [])]
    .map(([id, totals]) => ({ ...totals, id, projectId: null }))
    .sort(byAttended);
}

/** Whether a page's rows are sessions, which is what they are when it is grouped by them. */
export function isPageOfSessions<Row extends { id: string }>(
  group: AnalyticsBreakdownGroup,
  _page: AnalyticsBreakdownPage<Row>,
): _page is AnalyticsBreakdownPage<Row & { id: SessionId }> {
  return group === 'sessions';
}

/**
 * The rows of `page`, from rows already in a stable order. A page past the
 * end (the range narrowed, or an address kept from a busier week) answers the
 * last one rather than nothing.
 */
export function breakdownPage<Row>(
  rows: readonly Row[],
  page: number,
  limit: number,
): AnalyticsBreakdownPage<Row> {
  const last = Math.max(1, Math.ceil(rows.length / limit));
  const current = Math.min(page, last);
  const start = (current - 1) * limit;
  return { rows: rows.slice(start, start + limit), total: rows.length, page: current, limit };
}
