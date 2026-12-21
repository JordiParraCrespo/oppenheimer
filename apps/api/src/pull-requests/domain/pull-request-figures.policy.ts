import type { PullRequestLane } from '@oppenheimer/shared';
import {
  type AnalyticsBucket,
  type AnalyticsWindow,
  barOf,
  barsOf,
  hoursBetween,
  type MergeTimingFacts,
  median,
  periodOf,
} from './pull-request-analytics.policy';
import type { MergeBlocker } from './pull-request-merge.policy';

/** The lanes in the order the mix lists them. */
const LANES: PullRequestLane[] = ['deep', 'medium', 'quick'];

/** A count in the period on screen and in the one before it. */
export interface PeriodFigure {
  value: number;
  previous: number;
}

/** How many of these moments fall in each period; one that never came (null) is in neither. */
export function periodFigureOf(
  moments: readonly (string | null)[],
  window: AnalyticsWindow,
): PeriodFigure {
  const periods = moments.map((at) => periodOf(at, window));
  return {
    value: periods.filter((period) => period === 'current').length,
    previous: periods.filter((period) => period === 'previous').length,
  };
}

/**
 * When the viewer first submitted a review. Null without a login, and for
 * reviews GitHub would not give: GitHub saying no is not nobody reviewing.
 */
export function viewerReviewedAt(
  reviews: readonly { login: string; submittedAt: string | null }[] | null,
  viewerLogin: string | null,
): string | null {
  if (!viewerLogin) return null;
  return (
    reviews?.find((review) => review.login === viewerLogin && review.submittedAt)?.submittedAt ??
    null
  );
}

/**
 * What each bar of the chart holds: the pull requests opened and merged in it.
 * A bar counts this period only, the same test the headline figures use: over a
 * quarter the first bar is the Monday of the week the window opens in, usually
 * before `from`, and what was opened in that tail is the previous period's.
 * Over a week or a month the part of a day the window opens in has no bar, so
 * the bars can sum to less than the figure.
 */
export function chartBarsOf(
  pulls: readonly MergeTimingFacts[],
  window: AnalyticsWindow,
  bucket: AnalyticsBucket,
): { date: string; created: number; merged: number }[] {
  const tally = (moments: readonly (string | null)[]) => {
    const byBar = new Map<string, number>();
    for (const at of moments) {
      if (at === null || periodOf(at, window) !== 'current') continue;
      const bar = barOf(at, window, bucket);
      byBar.set(bar, (byBar.get(bar) ?? 0) + 1);
    }
    return byBar;
  };
  const created = tally(pulls.map((pull) => pull.createdAt));
  const merged = tally(pulls.map((pull) => pull.mergedAt));
  return barsOf(window, bucket).map((date) => ({
    date,
    created: created.get(date) ?? 0,
    merged: merged.get(date) ?? 0,
  }));
}

/**
 * The pull requests merged in each period, by lane. One whose files were not
 * read has no lane and is in none: a guessed lane would skew the mix.
 */
export function laneMixOf(
  pulls: readonly { lane: PullRequestLane | null; mergedAt: string | null }[],
  window: AnalyticsWindow,
): ({ lane: PullRequestLane } & PeriodFigure)[] {
  return LANES.map((lane) => ({
    lane,
    ...periodFigureOf(
      pulls.filter((pull) => pull.lane === lane).map((pull) => pull.mergedAt),
      window,
    ),
  }));
}

/** What holds the open pull requests, with the median wait of each; the most common first. */
export function waitingMixOf(
  open: readonly { blocker: MergeBlocker | null; createdAt: string }[],
  now: Date,
): { reason: MergeBlocker; value: number; medianHours: number | null }[] {
  const waiting = new Map<MergeBlocker, number[]>();
  for (const { blocker, createdAt } of open) {
    if (!blocker) continue;
    waiting.set(blocker, [...(waiting.get(blocker) ?? []), hoursBetween(createdAt, now)]);
  }
  return [...waiting.entries()]
    .map(([reason, hours]) => ({ reason, value: hours.length, medianHours: median(hours) }))
    .sort((a, b) => b.value - a.value);
}

/**
 * Each pull request once, as the last read of it, in the place of the first:
 * one can be reached both open and closed, or as a detail and as a listing row.
 */
export function countedOnce<T>(pulls: readonly T[], identityOf: (pull: T) => string): T[] {
  return [...new Map(pulls.map((pull) => [identityOf(pull), pull])).values()];
}
