import type { AnalyticsQuery } from '@oppenheimer/frontend-consumer';
import { viewerTimeZone } from '@oppenheimer/frontend-web';
import { useMemo } from 'react';
import { useAnalyticsProject } from '../../../../hooks/use-analytics-project';
import { useAnalyticsRange } from '../../../../hooks/use-analytics-view';
import { activityRangeOf } from '../../lib/analytics-year';

/**
 * The year the Activity panel reads, whatever the range: no comparison, one
 * object per day. It follows the picked project, as the tiles above it do,
 * so the streaks are that project's.
 */
export function useActivityQuery(): AnalyticsQuery {
  const { today } = useAnalyticsRange();
  const { projectId } = useAnalyticsProject();
  return useMemo(
    () => ({ ...activityRangeOf(today), timeZone: viewerTimeZone(), compare: false, projectId }),
    [today, projectId],
  );
}
