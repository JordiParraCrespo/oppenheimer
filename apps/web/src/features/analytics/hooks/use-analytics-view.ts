import { useNow } from '@oppenheimer/design-system-web';
import { todayIn } from '@oppenheimer/frontend-web';
import { useNavigate, useSearch } from '@tanstack/react-router';
import {
  type AnalyticsGroup,
  type AnalyticsRange,
  DEFAULT_GROUP,
  DEFAULT_RANGE,
} from '../lib/analytics-search';

/** Analytics' range and grouping, in the URL; the defaults leave the address plain. */
export function useAnalyticsView() {
  const search = useSearch({ from: '/_authenticated/analytics' });
  const navigate = useNavigate({ from: '/analytics' });
  const range = search.range ?? DEFAULT_RANGE;
  const group = search.group ?? DEFAULT_GROUP;
  return {
    today: todayIn(useNow(60_000)),
    range,
    group,
    setRange: (next: AnalyticsRange) =>
      navigate({
        search: (prev) => ({ ...prev, range: next === DEFAULT_RANGE ? undefined : next }),
      }),
    setGroup: (next: AnalyticsGroup) =>
      navigate({
        search: (prev) => ({ ...prev, group: next === DEFAULT_GROUP ? undefined : next }),
      }),
  };
}
