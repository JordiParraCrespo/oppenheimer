import type { SessionAnalyticsQuery } from '@oppenheimer/frontend-consumer';
import { viewerTimeZone } from '@oppenheimer/frontend-web';
import { useMemo } from 'react';
import { daysOf } from '../lib/analytics-search';
import { useAnalyticsProject } from './use-analytics-project';
import { useAnalyticsRange } from './use-analytics-view';

/** The Sessions tab's read: the range's days in the reader's zone, and the project when one is picked. */
export function useSessionAnalyticsQuery(): SessionAnalyticsQuery {
  const { range, today } = useAnalyticsRange();
  const { projectId } = useAnalyticsProject();
  return useMemo(
    () => ({
      ...daysOf(range, today),
      timeZone: viewerTimeZone(),
      ...(projectId ? { projectId } : {}),
    }),
    [range, today, projectId],
  );
}
