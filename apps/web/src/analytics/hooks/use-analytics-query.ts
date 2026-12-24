import type { AnalyticsQuery } from '@oppenheimer/frontend-consumer';
import { viewerTimeZone } from '@oppenheimer/frontend-web';
import { useMemo } from 'react';
import { useAnalyticsProject } from './use-analytics-project';
import { useAnalyticsRange } from './use-analytics-view';

/**
 * The read Analytics asks for: its range in the reader's timezone, and the
 * project when one is picked; one object per range, day and project.
 */
export function useAnalyticsQuery(): AnalyticsQuery {
  const { days } = useAnalyticsRange();
  const { projectId } = useAnalyticsProject();
  return useMemo(
    () => ({ from: days.from, to: days.to, timeZone: viewerTimeZone(), projectId }),
    [days.from, days.to, projectId],
  );
}
