import { addDays, searchPage, searchText } from '@oppenheimer/frontend-web';
import { z } from 'zod';

/** The Runs tab's status pills, in the frames' order. */
export const RUN_STATUS_TABS = ['all', 'completed', 'failed', 'running'] as const;
export type RunStatusTab = (typeof RUN_STATUS_TABS)[number];

/** The named periods the list offers, in the reader's calendar: yesterday, and the others ending today. */
export const RUN_RANGES = ['today', 'yesterday', 'd7', 'd30'] as const;
export type RunRange = (typeof RUN_RANGES)[number];
export const DEFAULT_RUN_RANGE: RunRange = 'd30';

/**
 * The longest picked period: the runs API's (`RUN_RANGE_MAX_DAYS`), spelled
 * here because the schema runs on every route's first load and the shared
 * catalog is not worth a place there.
 */
const RUN_PICKED_MAX_DAYS = 90;

/** Each named period's length in days, and how many days before today it ends. */
const SPAN: Record<RunRange, { days: number; endsAgo: number }> = {
  today: { days: 1, endsAgo: 0 },
  yesterday: { days: 1, endsAgo: 1 },
  d7: { days: 7, endsAgo: 0 },
  d30: { days: 30, endsAgo: 0 },
};

/** The windows links wrote before the list took days, as the periods that replace them. */
const LEGACY_WINDOW = { '24h': 'today', '7d': 'd7', '30d': 'd30' } as const satisfies Record<
  string,
  RunRange
>;

/** A named period's days, both ends included, counted back from `today`. */
export function runDaysOf(range: RunRange, today: string): { from: string; to: string } {
  const { days, endsAgo } = SPAN[range];
  const to = addDays(today, -endsAgo);
  return { from: addDays(to, -(days - 1)), to };
}

const DAY_MS = 86_400_000;

/** A picked period, in order; past its longest, it keeps its last days. */
export function clampedRunDays(from: string, to: string): { from: string; to: string } {
  const [first, last] = from <= to ? [from, to] : [to, from];
  const days =
    Math.round((Date.parse(`${last}T00:00:00Z`) - Date.parse(`${first}T00:00:00Z`)) / DAY_MS) + 1;
  return days > RUN_PICKED_MAX_DAYS
    ? { from: addDays(last, -(RUN_PICKED_MAX_DAYS - 1)), to: last }
    : { from: first, to: last };
}

/** A calendar day that exists, or nothing. */
const searchDay = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((value) => {
    const at = Date.parse(`${value}T00:00:00Z`);
    return !Number.isNaN(at) && new Date(at).toISOString().slice(0, 10) === value;
  })
  .optional()
  .catch(undefined);

/**
 * The runs list's facets and page, in the URL: a filtered list is a link
 * someone can send. Declared on each route that shows the list, and the only
 * reading of it: a value it does not accept reads as absent, which is the
 * default. The period is a named `range` or picked `from` and `to`, which win;
 * a link's old `window` reads as the period that replaced it.
 */
export const runsSearchSchema = z
  .object({
    status: z.enum(RUN_STATUS_TABS).optional().catch(undefined),
    automation: searchText,
    project: searchText,
    range: z.enum(RUN_RANGES).optional().catch(undefined),
    window: z.enum(['24h', '7d', '30d']).optional().catch(undefined),
    from: searchDay,
    to: searchDay,
    page: searchPage,
  })
  .transform(({ window, from, to, range, ...rest }) => {
    const named: RunRange | undefined = range ?? (window ? LEGACY_WINDOW[window] : undefined);
    // Cast, or the search's type would narrow to the ranges other than the default.
    const kept = (named === DEFAULT_RUN_RANGE ? undefined : named) as RunRange | undefined;
    return {
      ...rest,
      range: kept,
      ...(from && to ? clampedRunDays(from, to) : { from: undefined, to: undefined }),
    };
  });
export type RunsSearch = z.infer<typeof runsSearchSchema>;
