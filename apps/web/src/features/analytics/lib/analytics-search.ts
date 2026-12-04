import { addDays } from '@oppenheimer/frontend-web';
import { z } from 'zod';

/** The ranges Analytics offers, each ending today in the reader's calendar. */
export const ANALYTICS_RANGES = ['today', 'd7', 'd30', 'd90'] as const;
export type AnalyticsRange = (typeof ANALYTICS_RANGES)[number];

const DAYS: Record<AnalyticsRange, number> = { today: 1, d7: 7, d30: 30, d90: 90 };

/** What the table under the charts groups by. */
export const ANALYTICS_GROUPS = ['projects', 'tasks', 'sessions'] as const;
export type AnalyticsGroup = (typeof ANALYTICS_GROUPS)[number];

export const DEFAULT_RANGE: AnalyticsRange = 'd7';
export const DEFAULT_GROUP: AnalyticsGroup = 'projects';

/** The address's range and grouping; anything it does not know is the default. */
export const analyticsSearchSchema = z.object({
  range: z.enum(ANALYTICS_RANGES).optional().catch(undefined),
  group: z.enum(ANALYTICS_GROUPS).optional().catch(undefined),
});

/** A range's days, both ends included, ending on `today`. */
export function daysOf(range: AnalyticsRange, today: string): { from: string; to: string } {
  return { from: addDays(today, -(DAYS[range] - 1)), to: today };
}
