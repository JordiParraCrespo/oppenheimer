import type { AnalyticsBreakdownQuery } from '@oppenheimer/frontend-consumer';
import { useSearchPage } from '@oppenheimer/frontend-web';
import { useMemo } from 'react';
import { useAnalyticsQuery } from '../../../hooks/use-analytics-query';
import { useAnalyticsView } from '../../../hooks/use-analytics-view';
import { ANALYTICS_PAGE_SIZE } from '../../../lib/analytics-page';

/**
 * The page of the breakdown the address asks for: Analytics' range and
 * project, the grouping and the page; one object per change of any of them.
 */
export function useAnalyticsBreakdownQuery(): AnalyticsBreakdownQuery {
  const { from, to, timeZone, projectId } = useAnalyticsQuery();
  const { group } = useAnalyticsView();
  const { page } = useSearchPage();
  return useMemo(
    () => ({ from, to, timeZone, projectId, group, page, limit: ANALYTICS_PAGE_SIZE }),
    [from, to, timeZone, projectId, group, page],
  );
}
