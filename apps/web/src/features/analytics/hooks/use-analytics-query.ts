import type { AnalyticsQuery } from '@oppenheimer/frontend-consumer';
import { viewerTimeZone } from '@oppenheimer/frontend-web';
import { useMemo } from 'react';
import { daysOf } from '../lib/analytics-search';
import { useAnalyticsRange } from './use-analytics-view';

/** The read Analytics asks for: its range in the reader's timezone, one object per range and day. */
export function useAnalyticsQuery(): AnalyticsQuery {
  const { range, today } = useAnalyticsRange();
  return useMemo(() => ({ ...daysOf(range, today), timeZone: viewerTimeZone() }), [range, today]);
}
