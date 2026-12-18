import type { LimitAnalyticsQuery, ToolAnalyticsQuery } from '@oppenheimer/frontend-consumer';
import { viewerTimeZone } from '@oppenheimer/frontend-web';
import { useMemo } from 'react';
import { useAnalyticsProject } from './use-analytics-project';
import { useAnalyticsRange } from './use-analytics-view';

/** AI's Tools page read: the range's days in the reader's zone, and the project when one is picked. */
export function useToolAnalyticsQuery(): ToolAnalyticsQuery {
  const { days } = useAnalyticsRange();
  const { projectId } = useAnalyticsProject();
  return useMemo(
    () => ({
      from: days.from,
      to: days.to,
      timeZone: viewerTimeZone(),
      ...(projectId ? { projectId } : {}),
    }),
    [days.from, days.to, projectId],
  );
}

/** AI's Limits page read: the range's days in the reader's zone. A window is no project's. */
export function useLimitAnalyticsQuery(): LimitAnalyticsQuery {
  const { days } = useAnalyticsRange();
  return useMemo(
    () => ({ from: days.from, to: days.to, timeZone: viewerTimeZone() }),
    [days.from, days.to],
  );
}
