import type { BarDatum, ChartSeries, DataTone, KpiFamily } from '@oppenheimer/design-system-web';
import { Eye, GitMerge, Hourglass, type LucideIcon } from '@oppenheimer/design-system-web/icons';
import type {
  CiFindingRelation,
  PullRequestAnalytics,
  PullRequestAnalyticsRange,
  PullRequestLane,
} from '@oppenheimer/frontend-consumer';

export const DAY_SERIES = (created: string, merged: string): ChartSeries[] => [
  { key: 'created', label: created, tone: 'chart-1' },
  { key: 'merged', label: merged, tone: 'chart-2' },
];

/**
 * The headline tiles' look, held once for the tiles and their placeholder.
 * None draws a sparkline: the read has created and merged by day, not what
 * you reviewed or the waits, which are medians over the period.
 */
export const HEADLINE_FIGURES = {
  reviewedByYou: { label: 'pullRequests.analytics.reviewedByYou', family: 'activity', icon: Eye },
  waitForReview: { label: 'pullRequests.analytics.waitForReview', family: 'time', icon: Hourglass },
  timeToMerge: { label: 'pullRequests.analytics.timeToMerge', family: 'time', icon: GitMerge },
} as const satisfies Record<string, { label: string; family: KpiFamily; icon: LucideIcon }>;

export const LANE_TONE: Record<PullRequestLane, DataTone> = {
  quick: 'chart-1',
  medium: 'chart-2',
  deep: 'chart-3',
};

export const RELATION_TONE: Record<CiFindingRelation, DataTone> = {
  this_change: 'chart-1',
  unrelated: 'chart-2',
  unclear: 'chart-3',
};

/** A share the API gives as 0 to 1, as a whole percentage; null stays unmeasured. */
export function percentOf(share: number | null): string | null {
  return share === null ? null : `${Math.round(share * 100)}%`;
}

/** One bar per day: the day of the month, with the month under the first bar of each. */
export function dayBars(
  analytics: PullRequestAnalytics,
  locale: string,
  weekOf?: (date: string) => string,
): BarDatum[] {
  return analytics.days.map((day, index) => {
    const date = new Date(`${day.date}T00:00:00Z`);
    const before = index === 0 ? null : analytics.days[index - 1];
    // A month's name sits under the first bar that falls in it, whether the
    // bars are days or weeks. Asking whether the day of the month is 1 — or,
    // for a week bar, 1 to 7 — labelled a quarter of the week bars and made
    // the chart's own label ceiling impossible to keep.
    const startsMonth =
      before === null || new Date(`${before.date}T00:00:00Z`).getUTCMonth() !== date.getUTCMonth();
    return {
      key: day.date,
      label: String(date.getUTCDate()),
      sublabel: startsMonth
        ? date.toLocaleString(locale, { month: 'short', timeZone: 'UTC' })
        : undefined,
      // A week's bar says which week it is, rather than the day it starts on.
      readoutLabel:
        analytics.bucket === 'week' && weekOf
          ? weekOf(
              date.toLocaleDateString(locale, { month: 'short', day: 'numeric', timeZone: 'UTC' }),
            )
          : undefined,
      values: { created: day.created, merged: day.merged },
    };
  });
}

/**
 * How many days each range compares against: read from the range, not from
 * `to - from`, since today runs from local midnight to now and is less than
 * a day long until it ends.
 */
export const RANGE_DAYS: Record<PullRequestAnalyticsRange, number> = {
  today: 1,
  week: 7,
  month: 30,
  quarter: 90,
};

/** `Sep 5 – Oct 4`, or `Dec 5` for a period inside one local day (today). */
export function rangeLabel(analytics: PullRequestAnalytics, locale: string): string {
  const format = (at: string) =>
    new Date(at).toLocaleDateString(locale, { month: 'short', day: 'numeric' });
  const from = format(analytics.from);
  const to = format(analytics.to);
  return from === to ? from : `${from} – ${to}`;
}

export function shareOf(value: number, total: number): number {
  return total ? Math.round((value / total) * 100) : 0;
}
