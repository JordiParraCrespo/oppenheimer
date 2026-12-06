import type { AnalyticsQuery } from '@oppenheimer/frontend-consumer';
import { viewerTimeZone } from '@oppenheimer/frontend-web';
import { useMemo } from 'react';
import { activityRangeOf } from '../lib/analytics-year';
import { useAnalyticsView } from './use-analytics-view';

/** The year the Activity panel reads, whatever the range: no comparison, one object per day. */
export function useActivityQuery(): AnalyticsQuery {
  const { today } = useAnalyticsView();
  return useMemo(
    () => ({ ...activityRangeOf(today), timeZone: viewerTimeZone(), compare: false }),
    [today],
  );
}
