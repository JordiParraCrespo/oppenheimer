import { useNow } from '@oppenheimer/design-system-web';
import { todayIn } from '@oppenheimer/frontend-web';
import { useNavigate, useSearch } from '@tanstack/react-router';
import { narrowed } from '../lib/analytics-page';
import {
  type AnalyticsGroup,
  type AnalyticsRange,
  clampedDays,
  DEFAULT_GROUP,
  DEFAULT_RANGE,
  DEFAULT_SESSIONS_GROUP,
  daysOf,
  type SessionsGroup,
} from '../lib/analytics-search';

/**
 * Analytics' range, in the address and shared by every tab: changing it keeps
 * the tab and the tab's own search, and takes a long list back to its first page. The default leaves the address plain.
 *
 * `range` is undefined while a picked period is on; `days` is what every
 * read asks for either way, the named range's days or the picked ones.
 */
export function useAnalyticsRange() {
  const search = useSearch({ from: '/_authenticated/analytics' });
  const navigate = useNavigate();
  const today = todayIn(useNow(60_000));
  const picked = search.from && search.to ? { from: search.from, to: search.to } : undefined;
  const range = picked ? undefined : (search.range ?? DEFAULT_RANGE);
  return {
    today,
    range,
    days: picked ?? daysOf(range ?? DEFAULT_RANGE, today),
    setRange: (next: AnalyticsRange) =>
      navigate({
        to: '.',
        search: (previous: Record<string, unknown>) =>
          narrowed(previous, {
            range: next === DEFAULT_RANGE ? undefined : next,
            from: undefined,
            to: undefined,
          }),
      }),
    setDays: (next: { from: string; to: string }) =>
      navigate({
        to: '.',
        search: (previous: Record<string, unknown>) =>
          narrowed(previous, { range: undefined, ...clampedDays(next.from, next.to) }),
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
        search: (previous) =>
          narrowed(previous, { group: next === DEFAULT_GROUP ? undefined : next }),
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
        search: (previous) =>
          narrowed(previous, { group: next === DEFAULT_SESSIONS_GROUP ? undefined : next }),
      }),
  };
}
