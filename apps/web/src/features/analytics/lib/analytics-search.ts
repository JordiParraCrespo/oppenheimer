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

/**
 * The address's range, shared by every tab, so switching tabs keeps it;
 * anything it does not know is the default.
 */
export const analyticsSearchSchema = z.object({
  range: z.enum(ANALYTICS_RANGES).optional().catch(undefined),
  /** One project's numbers; none is the whole workspace. */
  project: z.string().uuid().optional().catch(undefined),
});

/** The AI tab's own grouping of the table under its charts. */
export const analyticsAiSearchSchema = z.object({
  group: z.enum(ANALYTICS_GROUPS).optional().catch(undefined),
});

/** The Sessions tab's table: by session first, since a row opens one. */
export const SESSIONS_GROUPS = ['sessions', 'tasks', 'projects'] as const;
export type SessionsGroup = (typeof SESSIONS_GROUPS)[number];
export const DEFAULT_SESSIONS_GROUP: SessionsGroup = 'sessions';

/** The Sessions tab's own grouping of its table. */
export const analyticsSessionsSearchSchema = z.object({
  group: z.enum(SESSIONS_GROUPS).optional().catch(undefined),
});

/** Analytics' tabs, in the order the strip draws them; each is a route. */
export const ANALYTICS_TABS = ['sessions', 'ai', 'github'] as const;
export type AnalyticsTab = (typeof ANALYTICS_TABS)[number];

/** A range's days, both ends included, ending on `today`. */
export function daysOf(range: AnalyticsRange, today: string): { from: string; to: string } {
  return { from: addDays(today, -(DAYS[range] - 1)), to: today };
}
