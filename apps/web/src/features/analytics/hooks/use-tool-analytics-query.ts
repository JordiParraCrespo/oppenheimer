import type { LimitAnalyticsQuery, ToolAnalyticsQuery } from '@oppenheimer/frontend-consumer';
import { viewerTimeZone } from '@oppenheimer/frontend-web';
import { useMemo } from 'react';
import { daysOf } from '../lib/analytics-search';
import { useAnalyticsProject } from './use-analytics-project';
import { useAnalyticsRange } from './use-analytics-view';

/** AI's Tools page read: the range's days in the reader's zone, and the project when one is picked. */
export function useToolAnalyticsQuery(): ToolAnalyticsQuery {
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

/** AI's Limits page read: the range's days in the reader's zone. A window is no project's. */
export function useLimitAnalyticsQuery(): LimitAnalyticsQuery {
  const { range, today } = useAnalyticsRange();
  return useMemo(() => ({ ...daysOf(range, today), timeZone: viewerTimeZone() }), [range, today]);
}
