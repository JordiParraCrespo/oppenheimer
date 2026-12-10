import type { AnalyticsQuery } from '@oppenheimer/frontend-consumer';
import { viewerTimeZone } from '@oppenheimer/frontend-web';
import { useMemo } from 'react';
import { daysOf } from '../lib/analytics-search';
import { useAnalyticsProject } from './use-analytics-project';
import { useAnalyticsRange, useAnalyticsToday } from './use-analytics-view';

/**
 * The read Analytics asks for: its range in the reader's timezone, and the
 * project when one is picked; one object per range, day and project.
 */
export function useAnalyticsQuery(): AnalyticsQuery {
  const { range } = useAnalyticsRange();
  const today = useAnalyticsToday();
  const { projectId } = useAnalyticsProject();
  return useMemo(
    () => ({ ...daysOf(range, today), timeZone: viewerTimeZone(), projectId }),
    [range, today, projectId],
  );
}
