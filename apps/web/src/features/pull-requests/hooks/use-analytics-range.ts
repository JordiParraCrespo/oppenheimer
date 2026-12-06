import type { PullRequestAnalyticsRange } from '@oppenheimer/frontend-consumer';
import { useSearch } from '@tanstack/react-router';

/** Analytics' shared ranges, as the pull request read names them. */
const RANGE_OF = {
  today: 'today',
  d7: 'week',
  d30: 'month',
  d90: 'quarter',
} as const satisfies Record<string, PullRequestAnalyticsRange>;

/**
 * The GitHub tab's range: the one every Analytics tab shares, in the
 * address (7 days when it names none), as `GET /pulls/analytics` takes it.
 * The header changes it; this tab only reads it.
 */
export function useAnalyticsRange(): { range: PullRequestAnalyticsRange } {
  const search = useSearch({ from: '/_authenticated/analytics' });
  return { range: RANGE_OF[search.range ?? 'd7'] };
}
