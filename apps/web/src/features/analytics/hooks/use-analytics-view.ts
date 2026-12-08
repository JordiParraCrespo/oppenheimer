import { useNow } from '@oppenheimer/design-system-web';
import { todayIn } from '@oppenheimer/frontend-web';
import { useNavigate, useSearch } from '@tanstack/react-router';
import {
  type AnalyticsGroup,
  type AnalyticsRange,
  DEFAULT_GROUP,
  DEFAULT_RANGE,
  DEFAULT_SESSIONS_GROUP,
  type SessionsGroup,
} from '../lib/analytics-search';

/**
 * Analytics' range, in the address and shared by every tab: changing it keeps
 * the tab and the tab's own search, and takes a long list back to its first page. The default leaves the address plain.
 */
export function useAnalyticsRange() {
  const search = useSearch({ from: '/_authenticated/analytics' });
  const navigate = useNavigate();
  return {
    today: todayIn(useNow(60_000)),
    range: search.range ?? DEFAULT_RANGE,
    setRange: (next: AnalyticsRange) =>
      navigate({
        to: '.',
        search: (previous: Record<string, unknown>) => ({
          ...previous,
          range: next === DEFAULT_RANGE ? undefined : next,
          page: undefined,
        }),
      }),
  };
}

/** The AI tab's range and the grouping of its table, in the address. */
export function useAnalyticsView() {
  const { today, range } = useAnalyticsRange();
  const search = useSearch({ from: '/_authenticated/analytics/ai/' });
  const navigate = useNavigate({ from: '/analytics/ai/' });
  return {
    today,
    range,
    group: search.group ?? DEFAULT_GROUP,
    setGroup: (next: AnalyticsGroup) =>
      navigate({
        search: (previous) => ({
          ...previous,
          group: next === DEFAULT_GROUP ? undefined : next,
          page: undefined,
        }),
      }),
  };
}

/** The Sessions tab's grouping of its table, in the address. */
export function useSessionsGroup() {
  const search = useSearch({ from: '/_authenticated/analytics/sessions' });
  const navigate = useNavigate({ from: '/analytics/sessions' });
  return {
    group: search.group ?? DEFAULT_SESSIONS_GROUP,
    setGroup: (next: SessionsGroup) =>
      navigate({
        search: (previous) => ({
          ...previous,
          group: next === DEFAULT_SESSIONS_GROUP ? undefined : next,
          page: undefined,
        }),
      }),
  };
}
