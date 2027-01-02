import type {
  PullRequestCheckState,
  PullRequestMergeBlocker,
  PullRequestScope,
} from '@oppenheimer/shared';
import { Time } from '@oppenheimer/shared/time';
import { type ReviewVerdict, verdictsByReviewer } from './pull-request-reviewer.policy';

/** What GitHub says about a pull request, in the words these rules need. */
export interface MergeFacts {
  draft: boolean;
  merged: boolean;
  state: 'open' | 'closed';
  /** Null while GitHub is still computing it. */
  mergeable: boolean | null;
  mergeableState: string;
  /** `unavailable`: GitHub would not show them, so nothing says the merge would pass. */
  checks: PullRequestCheckState;
  /** Each reviewer's latest verdict. */
  verdicts: readonly ReviewVerdict[];
}

/** What GitHub said of the head's checks, as far as a tally of them reads. */
export interface CheckTally {
  state: PullRequestCheckState;
  total: number;
  passed: number;
  failed: number;
  pending: number;
}

/** How the checks stand. None read is `unavailable`, never `none`: GitHub would not show them. */
export function checkStateOf(checks: Pick<CheckTally, 'state'> | null): PullRequestCheckState {
  return checks?.state ?? 'unavailable';
}

/** The checks counted, with the ones that failed; nothing counted where GitHub would not show them. */
export function checkTallyOf<TFailing>(
  checks: (CheckTally & { failing?: TFailing[] }) | null,
): CheckTally & { failing: TFailing[] } {
  if (checks) return { ...checks, failing: checks.failing ?? [] };
  return { state: checkStateOf(null), total: 0, passed: 0, failed: 0, pending: 0, failing: [] };
}

/** What holds a pull request, first match wins, so the queue names the one thing to do next. */
export type MergeBlocker = PullRequestMergeBlocker;

/**
 * GitHub says the branch does not merge cleanly. While it is still computing
 * that (`mergeable` null) there is no conflict to report.
 */
export function hasConflicts(facts: Pick<MergeFacts, 'mergeable' | 'mergeableState'>): boolean {
  return facts.mergeable === false || facts.mergeableState === 'dirty';
}

export function mergeBlocker(facts: MergeFacts): MergeBlocker | null {
  if (facts.merged || facts.state === 'closed') return null;
  if (facts.draft) return 'draft';
  if (hasConflicts(facts)) return 'conflicts';
  if (facts.checks === 'failing') return 'checks_failing';
  if (facts.checks === 'running') return 'checks_running';
  if (facts.checks === 'unavailable') return 'checks_unavailable';
  if (facts.verdicts.includes('CHANGES_REQUESTED')) return 'changes_requested';
  if (facts.mergeableState === 'behind') return 'behind';
  if (facts.mergeableState === 'blocked') return 'approval_required';
  return null;
}

export type GateState = 'done' | 'failed' | 'pending';

const CHECKS_GATE: Record<PullRequestCheckState, GateState> = {
  failing: 'failed',
  running: 'pending',
  unavailable: 'pending',
  passing: 'done',
  none: 'done',
};

/**
 * The path to merge: checks, conflicts, merge, each met, failed or still to
 * come. Review is not a gate of its own: what a review holds is the merge's
 * blocker (`changes_requested`, `approval_required`).
 */
export function mergeGates(facts: MergeFacts): Record<'checks' | 'conflicts' | 'merge', GateState> {
  return {
    checks: CHECKS_GATE[facts.checks],
    conflicts: conflictsGate(facts),
    merge: facts.merged ? 'done' : 'pending',
  };
}

function conflictsGate(facts: MergeFacts): GateState {
  if (hasConflicts(facts)) return 'failed';
  return facts.mergeable === null ? 'pending' : 'done';
}

/** Each reviewer's latest verdict, oldest review first in, dismissals and pending drafts left out. */
export function latestVerdicts(
  reviews: readonly { login: string; state: string }[],
  authorLogin: string,
): ReviewVerdict[] {
  return [...verdictsByReviewer(reviews, authorLogin).values()];
}

/** The branch every session pushes (`oppenheimer/<slug>`): how a pull request is known to be an agent's. */
export const SESSION_BRANCH_PREFIX = 'oppenheimer/';

export function isSessionBranch(headRef: string): boolean {
  return headRef.startsWith(SESSION_BRANCH_PREFIX);
}

/** Who a row says wrote it: a session, by its branch, or a person. */
export function authorKindOf(headRef: string): 'session' | 'person' {
  return isSessionBranch(headRef) ? 'session' : 'person';
}

/** Whole seconds a pull request has waited since it was opened, never negative when clocks disagree. */
export function waitingSecondsOf(openedAt: Date, now: Date): number {
  return Math.max(0, Math.round(Time.fromDate(now).since(Time.fromDate(openedAt)).toSeconds()));
}

/**
 * Whose queue a pull request is in: yours or your sessions', a review someone
 * asked of you, or the rest of what you watch. Without a GitHub login only the
 * sessions' are known to be yours, and nothing is a review request. Logins
 * are compared without case, as GitHub treats them. The stored queue pages
 * and counts by the same rule, rendered as SQL by `scopeSql`.
 */
export function scopeOf(
  pull: { authorLogin: string; headRef: string; requestedReviewers: readonly string[] },
  viewerLogin: string | null,
): PullRequestScope {
  const viewer = viewerLogin?.toLowerCase() ?? null;
  const isViewer = (login: string) => viewer !== null && login.toLowerCase() === viewer;
  if (isSessionBranch(pull.headRef) || isViewer(pull.authorLogin)) return 'mine';
  if (pull.requestedReviewers.some(isViewer)) return 'requested';
  return 'watching';
}

/**
 * `scopeOf` as a SQL expression over a row's columns, named by `column`, for
 * the stored queue to filter, order and count by. Its parameters are
 * `scopeSqlParameters`. Change the two together: the integration spec holds
 * them to one table of cases.
 */
export function scopeSql(
  column: (name: 'headRef' | 'authorLogin' | 'requestedReviewers') => string,
): string {
  const viewer = 'lower(CAST(:viewer AS varchar))';
  const mine = `starts_with(${column('headRef')}, :sessionBranch) OR lower(${column('authorLogin')}) = ${viewer}`;
  const requested = `EXISTS (SELECT 1 FROM unnest(${column('requestedReviewers')}) AS reviewer WHERE lower(reviewer) = ${viewer})`;
  return `CASE WHEN ${mine} THEN 'mine' WHEN ${requested} THEN 'requested' ELSE 'watching' END`;
}

/** The parameters `scopeSql` reads. */
export function scopeSqlParameters(viewerLogin: string | null): {
  viewer: string | null;
  sessionBranch: string;
} {
  return { viewer: viewerLogin, sessionBranch: SESSION_BRANCH_PREFIX };
}
