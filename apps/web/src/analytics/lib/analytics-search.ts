import { addDays, searchPage } from '@oppenheimer/frontend-web';
import {
  BOT_ANALYTICS_MAX_DAYS,
  calendarDateSchema,
  SESSION_ANALYTICS_MAX_DAYS,
  uuidSchema,
  WORK_ANALYTICS_MAX_DAYS,
} from '@oppenheimer/shared';
import { calendarDaysCovered } from '@oppenheimer/shared/time';
import { z } from 'zod';

/**
 * The ranges Analytics offers, in the reader's calendar: yesterday, and the
 * others ending today.
 */
export const ANALYTICS_RANGES = ['today', 'yesterday', 'd7', 'd30', 'd90'] as const;
export type AnalyticsRange = (typeof ANALYTICS_RANGES)[number];

/** The ranges the GitHub tab reads: its window is hours back from now, not calendar days. */
export const GITHUB_RANGES = [
  'today',
  'd7',
  'd30',
  'd90',
] as const satisfies readonly AnalyticsRange[];

/** Each range's length in days, and how many days before today it ends. */
const SPAN: Record<AnalyticsRange, { days: number; endsAgo: number }> = {
  today: { days: 1, endsAgo: 0 },
  yesterday: { days: 1, endsAgo: 1 },
  d7: { days: 7, endsAgo: 0 },
  d30: { days: 30, endsAgo: 0 },
  d90: { days: 90, endsAgo: 0 },
};

/**
 * The longest picked period: the shortest any tab's read takes, so a period
 * picked on one tab still reads on every other.
 */
export const CUSTOM_MAX_DAYS = Math.min(
  SESSION_ANALYTICS_MAX_DAYS,
  WORK_ANALYTICS_MAX_DAYS,
  BOT_ANALYTICS_MAX_DAYS,
);

/** A picked period, both ends included; past its longest, it keeps its last days. */
export function clampedDays(from: string, to: string): { from: string; to: string } {
  const [first, last] = from <= to ? [from, to] : [to, from];
  return calendarDaysCovered(first, last) > CUSTOM_MAX_DAYS
    ? { from: addDays(last, -(CUSTOM_MAX_DAYS - 1)), to: last }
    : { from: first, to: last };
}

/** What the table under the charts groups by. */
export const ANALYTICS_GROUPS = ['projects', 'tasks', 'sessions'] as const;
export type AnalyticsGroup = (typeof ANALYTICS_GROUPS)[number];

export const DEFAULT_RANGE: AnalyticsRange = 'd7';
export const DEFAULT_GROUP: AnalyticsGroup = 'projects';

/**
 * The address's range and project, shared by every tab, so switching tabs
 * keeps them; anything it does not know is the default (every project). A
 * picked period is `from` and `to`, which win over the range; one without the
 * other is dropped, and one too long keeps its last days.
 */
export const analyticsSearchSchema = z
  .object({
    range: z.enum(ANALYTICS_RANGES).optional().catch(undefined),
    project: uuidSchema.optional().catch(undefined),
    from: calendarDateSchema.optional().catch(undefined),
    to: calendarDateSchema.optional().catch(undefined),
  })
  .transform(({ from, to, ...rest }) =>
    from && to
      ? { ...rest, ...clampedDays(from, to) }
      : { ...rest, from: undefined, to: undefined },
  );

/** What a link to a tab may carry: the range or the picked days, and the project. */
export type AnalyticsAddress = z.input<typeof analyticsSearchSchema>;

/** The AI tab's own grouping of the table under its charts, and the table's page. */
export const analyticsAiSearchSchema = z.object({
  group: z.enum(ANALYTICS_GROUPS).optional().catch(undefined),
  page: searchPage,
});

/** The Sessions tab's table: by session first, since a row opens one. */
export const SESSIONS_GROUPS = ['sessions', 'tasks', 'projects'] as const;
export type SessionsGroup = (typeof SESSIONS_GROUPS)[number];
export const DEFAULT_SESSIONS_GROUP: SessionsGroup = 'sessions';

/** The Sessions tab's own grouping of its table, and the table's page. */
export const analyticsSessionsSearchSchema = z.object({
  group: z.enum(SESSIONS_GROUPS).optional().catch(undefined),
  page: searchPage,
});

/** The AI Tools page's page of its list of every tool. */
export const analyticsToolsSearchSchema = z.object({
  page: searchPage,
});

/** Analytics' tabs, in the order the strip draws them; each is a route. */
export const ANALYTICS_TABS = ['work', 'sessions', 'ai', 'github', 'bots'] as const;
export type AnalyticsTab = (typeof ANALYTICS_TABS)[number];

/** The AI tab's pages, in the order its sidebar rows list them; Overview is the tab's own path. */
export const AI_PAGES = ['overview', 'models', 'tools', 'limits'] as const;
export type AiPage = (typeof AI_PAGES)[number];

/** The address of an AI page. */
export function aiPagePath(page: AiPage) {
  return page === 'overview' ? '/analytics/ai' : (`/analytics/ai/${page}` as const);
}

/** The tabs whose rows belong to no project: a bot works for the workspace, not a project. */
const TABS_WITHOUT_PROJECT: ReadonlySet<string> = new Set(['bots']);

/** Whether a tab narrows by the project in the address, and so shows its picker. */
export function takesProject(tab: string): boolean {
  return !TABS_WITHOUT_PROJECT.has(tab);
}

/** A range's days, both ends included, counted back from `today`. */
export function daysOf(range: AnalyticsRange, today: string): { from: string; to: string } {
  const { days, endsAgo } = SPAN[range];
  const to = addDays(today, -endsAgo);
  return { from: addDays(to, -(days - 1)), to };
}
