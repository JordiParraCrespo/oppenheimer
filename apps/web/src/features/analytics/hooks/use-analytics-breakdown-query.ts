import type { AnalyticsBreakdownQuery } from '@oppenheimer/frontend-consumer';
import { useMemo } from 'react';
import { ANALYTICS_PAGE_SIZE } from '../lib/analytics-page';
import { useAnalyticsPage } from './use-analytics-page';
import { useAnalyticsQuery } from './use-analytics-query';
import { useAnalyticsView } from './use-analytics-view';

/**
 * The page of the breakdown the address asks for: Analytics' range and
 * project, the grouping and the page; one object per change of any of them.
 */
export function useAnalyticsBreakdownQuery(): AnalyticsBreakdownQuery {
  const { from, to, timeZone, projectId } = useAnalyticsQuery();
  const { group } = useAnalyticsView();
  const { page } = useAnalyticsPage();
  return useMemo(
    () => ({ from, to, timeZone, projectId, group, page, limit: ANALYTICS_PAGE_SIZE }),
    [from, to, timeZone, projectId, group, page],
  );
}
