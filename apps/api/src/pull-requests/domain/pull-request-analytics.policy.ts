import {
  CI_FINDING_RELATIONS,
  type CiFindingFlake,
  type CiFindingRelation,
  type PullRequestAnalyticsRange,
} from '@oppenheimer/shared';
import { Duration, Time } from '@oppenheimer/shared/time';
import { isSessionBranch } from './pull-request-merge.policy';

/** A UTC calendar day, for stepping dates and labels; an elapsed span is a `Duration`. */
const DAY_MS = 86_400_000;

/**
 * The most closed pull requests one Analytics read takes in full, newest
 * first: what keeps a page view's cost bounded by the window rather than by
 * the installation. Past it the answer says it is not complete.
 */
export const CLOSED_CEILING = 150;
const RANGE_DAYS: Record<PullRequestAnalyticsRange, number> = {
  today: 1,
  week: 7,
  month: 30,
  quarter: 90,
};

/** The period on screen and the one before it, both ending on `now`'s side. */
export interface AnalyticsWindow {
  days: number;
  from: Date;
  to: Date;
  previousFrom: Date;
  /**
   * Set for `today` only: the reader's local date the window is, and the one
   * bar it is drawn as. Every pull request in the period goes in that bar, so
   * the bar and the figure above it are the same count.
   */
  localDay?: string;
}

/**
 * A week, a month and a quarter are the last 7, 30 or 90 days up to now.
 * Today is the reader's calendar day, as the AI tab reads it: from midnight
 * in `timeZone` to now, against the whole day before, so a pull request
 * merged at 20:00 in Los Angeles is today's there and not tomorrow's in UTC.
 */
export function analyticsWindow(
  range: PullRequestAnalyticsRange,
  now: Date,
  timeZone = 'UTC',
): AnalyticsWindow {
  const days = RANGE_DAYS[range];
  const to = now;
  if (range === 'today') {
    const localDay = localDateOf(now, timeZone);
    return {
      days,
      from: startOfLocalDay(localDay, timeZone),
      to,
      previousFrom: startOfLocalDay(addDays(localDay, -1), timeZone),
      localDay,
    };
  }
  const from = Time.fromDate(to).subtract(Duration.days(days)).toDate();
  return {
    days,
    from,
    to,
    previousFrom: Time.fromDate(from).subtract(Duration.days(days)).toDate(),
  };
}

/** A moment's calendar date in `timeZone`, as `YYYY-MM-DD`. */
export function localDateOf(at: Date, timeZone: string): string {
  const { year, month, day } = zonedParts(at, timeZone);
  return `${year}-${pad(month)}-${pad(day)}`;
}

/**
 * The instant a local date begins in `timeZone`. Guess the UTC midnight, take
 * the zone's offset there, then once more at the corrected instant: the second
 * read is what keeps a day that changes its offset (DST) right. Where the
 * clocks jump forward at midnight (Santiago in September), midnight does not
 * exist and the second read lands on the evening before; the day then begins
 * at its first instant, which the first read found.
 */
export function startOfLocalDay(day: string, timeZone: string): Date {
  const guess = Date.parse(`${day}T00:00:00Z`);
  const first = guess - offsetOf(new Date(guess), timeZone);
  const second = new Date(guess - offsetOf(new Date(first), timeZone));
  return localDateOf(second, timeZone) === day ? second : new Date(first);
}

/** How far `timeZone`'s wall clock is ahead of UTC at `at`, in milliseconds. */
function offsetOf(at: Date, timeZone: string): number {
  const p = zonedParts(at, timeZone);
  const wall = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  return wall - Math.floor(at.getTime() / 1000) * 1000;
}

function zonedParts(at: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    minute: 'numeric',
    second: 'numeric',
  }).formatToParts(at);
  const read = (type: Intl.DateTimeFormatPartTypes) =>
    Number(parts.find((part) => part.type === type)?.value);
  return {
    year: read('year'),
    month: read('month'),
    day: read('day'),
    hour: read('hour'),
    minute: read('minute'),
    second: read('second'),
  };
}

function addDays(day: string, count: number): string {
  return new Date(Date.parse(`${day}T00:00:00Z`) + count * DAY_MS).toISOString().slice(0, 10);
}

function pad(value: number): string {
  return String(value).padStart(2, '0');
}

export type Period = 'current' | 'previous' | null;

export function periodOf(at: Date | string | null, window: AnalyticsWindow): Period {
  if (at === null) return null;
  const time = new Date(at).getTime();
  if (time >= window.from.getTime() && time <= window.to.getTime()) return 'current';
  if (time >= window.previousFrom.getTime() && time < window.from.getTime()) return 'previous';
  return null;
}

/** The median, the measure the area reports instead of the mean: one stuck PR must not move it. */
export function median(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2
    ? (sorted[middle] as number)
    : ((sorted[middle - 1] as number) + (sorted[middle] as number)) / 2;
}

export function hoursBetween(from: Date | string, to: Date | string): number {
  return Time.fromDate(new Date(to))
    .since(Time.fromDate(new Date(from)))
    .toHours();
}

/** What a pull request's wait for review is measured from: its opening, its author, its branch and the reviews read. */
export interface FirstReviewFacts {
  createdAt: string;
  authorLogin: string;
  headRef: string;
  /** Null when GitHub would not give them: unread, which is not unreviewed. */
  reviews: readonly { login: string; submittedAt: string | null }[] | null;
}

/**
 * Hours from opening to the first review someone other than the author
 * submitted. A pending draft has no moment and does not count; any other
 * reviewer does, a bot account included, since nothing read tells them apart.
 * Unread reviews, and none yet, have no wait rather than one of zero.
 */
export function firstReviewHoursOf(pull: FirstReviewFacts): number | null {
  if (!pull.reviews) return null;
  const first = pull.reviews
    .flatMap((review) =>
      review.login !== pull.authorLogin && review.submittedAt ? [review.submittedAt] : [],
    )
    .sort()[0];
  return first ? hoursBetween(pull.createdAt, first) : null;
}

/** Whose pull requests a wait is the median of: every one, a session's branch, or a person's. */
export type ReviewWaitAudience = 'all' | 'agents' | 'people';

function isInAudience(pull: FirstReviewFacts, audience: ReviewWaitAudience): boolean {
  if (audience === 'all') return true;
  return isSessionBranch(pull.headRef) === (audience === 'agents');
}

/**
 * The median wait for a first review over the pull requests opened in each
 * period, for one audience. A pull request with no wait (reviews unread, or
 * not reviewed yet) is in neither median, so a period of them has none.
 */
export function reviewWaitOf(
  pulls: readonly FirstReviewFacts[],
  window: AnalyticsWindow,
  audience: ReviewWaitAudience,
): { value: number | null; previous: number | null } {
  const hours = (period: 'current' | 'previous') =>
    pulls
      .filter((pull) => isInAudience(pull, audience) && periodOf(pull.createdAt, window) === period)
      .map(firstReviewHoursOf)
      .filter((value): value is number => value !== null);
  return { value: median(hours('current')), previous: median(hours('previous')) };
}

/** What a pull request's time to merge is measured from: its opening and, once merged, its merge. */
export interface MergeTimingFacts {
  createdAt: string;
  mergedAt: string | null;
}

/**
 * The median hours from opening to merge over the pull requests merged in
 * each period: placed by when they merged, not when they opened. One not
 * merged is in neither median, so a period with none has no median.
 */
export function timeToMergeOf(
  pulls: readonly MergeTimingFacts[],
  window: AnalyticsWindow,
): { value: number | null; previous: number | null } {
  const hours = (period: 'current' | 'previous') =>
    pulls.flatMap(({ createdAt, mergedAt }) =>
      mergedAt !== null && periodOf(mergedAt, window) === period
        ? [hoursBetween(createdAt, mergedAt)]
        : [],
    );
  return { value: median(hours('current')), previous: median(hours('previous')) };
}

/** Each day of the window as `YYYY-MM-DD` in UTC, oldest first; today's one local day. */
export function daysOf(window: AnalyticsWindow): string[] {
  if (window.localDay) return [window.localDay];
  return Array.from({ length: window.days }, (_, index) =>
    new Date(window.from.getTime() + (index + 1) * DAY_MS).toISOString().slice(0, 10),
  );
}

/**
 * What one bar of the chart covers. A quarter is drawn by the week: thirteen
 * bars, "Week of Aug 3", because ninety bars say less than thirteen, and a
 * day's count over a quarter is noise either way. A week and a month are drawn by the day.
 */
export type AnalyticsBucket = 'day' | 'week';

export function bucketOf(range: PullRequestAnalyticsRange): AnalyticsBucket {
  return range === 'quarter' ? 'week' : 'day';
}

/**
 * The first day of each bar, oldest first. By the day that is every day in the
 * window; by the week it is each Monday, the last one being the week the
 * window ends in, so the newest bar is the one still filling.
 */
export function barsOf(window: AnalyticsWindow, bucket: AnalyticsBucket): string[] {
  const days = daysOf(window);
  if (bucket === 'day') return days;
  const mondays = new Map<string, true>();
  for (const day of days) mondays.set(mondayOf(day), true);
  return [...mondays.keys()];
}

/**
 * The bar a moment in the period goes in: its UTC day, the Monday of that
 * over a quarter, and today's one local day for `today`, which every moment in
 * the period belongs to.
 */
export function barOf(at: string, window: AnalyticsWindow, bucket: AnalyticsBucket): string {
  if (window.localDay) return window.localDay;
  return bucket === 'week' ? mondayOf(at.slice(0, 10)) : at.slice(0, 10);
}

/** The Monday of a day's week, as `YYYY-MM-DD`. Weeks start on Monday, as the artboard labels them. */
export function mondayOf(day: string): string {
  const date = new Date(`${day}T00:00:00Z`);
  const weekday = (date.getUTCDay() + 6) % 7;
  return new Date(date.getTime() - weekday * DAY_MS).toISOString().slice(0, 10);
}

/**
 * The value `fraction` of the way through the sorted values, between the two
 * nearest when it falls between them: at a half it is the median, so the
 * median and the p75 drawn beside it come from one rule.
 */
export function percentile(values: readonly number[], fraction: number): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const position = (sorted.length - 1) * fraction;
  const below = Math.floor(position);
  const above = Math.ceil(position);
  const low = sorted[below] as number;
  return low + ((sorted[above] as number) - low) * (position - below);
}

/** How many diagnoses one check, flake verdict and relation hold. */
export interface CiDiagnosisTally {
  check: string;
  flake: CiFindingFlake;
  relation: CiFindingRelation;
  count: number;
}

export interface CiCheckSummary {
  check: string;
  diagnosed: number;
  flaky: number;
}

export interface CiSummary {
  diagnosed: number;
  flaky: number;
  /** Diagnosed flaky over diagnosed; null when nothing was diagnosed, which is not 0%. */
  flakyShare: number | null;
  /** Most diagnosed first, then by name, so two reads of one period list them alike. */
  checks: CiCheckSummary[];
  relations: { relation: CiFindingRelation; value: number }[];
}

/**
 * The period's diagnoses by check and by how they relate to the change. A
 * diagnosis marked `unsure` is not flaky: the share counts what someone said
 * was a flake, so it never reads higher than what was found.
 */
export function ciSummaryOf(tallies: readonly CiDiagnosisTally[]): CiSummary {
  const checks = new Map<string, CiCheckSummary>();
  const relations = new Map<CiFindingRelation, number>(
    CI_FINDING_RELATIONS.map((relation) => [relation, 0]),
  );
  let diagnosed = 0;
  let flaky = 0;
  for (const tally of tallies) {
    const check = checks.get(tally.check) ?? { check: tally.check, diagnosed: 0, flaky: 0 };
    const flake = tally.flake === 'flake' ? tally.count : 0;
    check.diagnosed += tally.count;
    check.flaky += flake;
    checks.set(tally.check, check);
    relations.set(tally.relation, (relations.get(tally.relation) ?? 0) + tally.count);
    diagnosed += tally.count;
    flaky += flake;
  }
  return {
    diagnosed,
    flaky,
    flakyShare: diagnosed === 0 ? null : flaky / diagnosed,
    checks: [...checks.values()].sort(
      (a, b) => b.diagnosed - a.diagnosed || a.check.localeCompare(b.check),
    ),
    relations: [...relations.entries()].map(([relation, value]) => ({ relation, value })),
  };
}

/** A pull request as GitHub's closed listing gave it, enough to say what came of it. */
export interface ClosedPullFact {
  githubRepoId: number;
  number: number;
  merged: boolean;
}

export interface AgentFunnel {
  followed: number;
  merged: number;
  /** Closed without merging. */
  closed: number;
  /** Not among the closed ones read: still open, or past what the read took. */
  notClosed: number;
  /** Merged over followed; null when no session followed one, which is not 0%. */
  mergedShare: number | null;
}

/**
 * What came of the pull requests sessions followed, matched by repository and
 * number against the closed ones the period's read took. One not among them
 * is counted apart, never as unmerged: with the read capped it may have
 * merged past what was read.
 */
export function agentFunnelOf(
  followed: readonly { githubRepoId: number; number: number }[],
  closed: readonly ClosedPullFact[],
): AgentFunnel {
  const outcome = new Map<string, boolean>(
    closed.map((pull) => [`${pull.githubRepoId}#${pull.number}`, pull.merged]),
  );
  const keys = new Set(followed.map((pull) => `${pull.githubRepoId}#${pull.number}`));
  let merged = 0;
  let closedCount = 0;
  for (const key of keys) {
    const fate = outcome.get(key);
    if (fate === true) merged += 1;
    else if (fate === false) closedCount += 1;
  }
  return {
    followed: keys.size,
    merged,
    closed: closedCount,
    notClosed: keys.size - merged - closedCount,
    mergedShare: keys.size === 0 ? null : merged / keys.size,
  };
}

/** One stop or close in a session's log. */
export interface SessionEndingFact {
  sessionId: string;
  occurredAt: Date;
}

/**
 * How long a review took, in hours: from the review session's start to the
 * first stop or close its log holds after it. A restart and a second stop do
 * not move it; a review with neither is still open, and has no duration
 * rather than one that grows with the clock.
 */
export function reviewHoursOf(
  startedAt: Date,
  endings: readonly SessionEndingFact[],
): number | null {
  const first = endings
    .map((ending) => ending.occurredAt.getTime())
    .filter((at) => at >= startedAt.getTime())
    .sort((a, b) => a - b)[0];
  return first === undefined ? null : hoursBetween(startedAt, new Date(first));
}

export interface ReviewSessionSummary {
  started: number;
  finished: number;
  /** No stop nor close in the log yet: counted, never measured. */
  open: number;
  medianHours: number | null;
  p75Hours: number | null;
}

/** The period's review sessions, with each one's time to its first stop or close. */
export function reviewSessionSummaryOf(
  reviews: readonly { sessionId: string; startedAt: Date }[],
  endings: readonly SessionEndingFact[],
): { summary: ReviewSessionSummary; hours: Map<string, number | null> } {
  const bySession = new Map<string, SessionEndingFact[]>();
  for (const ending of endings) {
    bySession.set(ending.sessionId, [...(bySession.get(ending.sessionId) ?? []), ending]);
  }
  const hours = new Map(
    reviews.map(
      (review) =>
        [
          review.sessionId,
          reviewHoursOf(review.startedAt, bySession.get(review.sessionId) ?? []),
        ] as const,
    ),
  );
  const measured = [...hours.values()].filter((value): value is number => value !== null);
  return {
    summary: {
      started: reviews.length,
      finished: measured.length,
      open: reviews.length - measured.length,
      medianHours: median(measured),
      p75Hours: percentile(measured, 0.75),
    },
    hours,
  };
}
