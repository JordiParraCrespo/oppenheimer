import type { SessionAnalyticsBreakdownQuery } from '@oppenheimer/frontend-consumer';
import { useMemo } from 'react';
import { ANALYTICS_PAGE_SIZE } from '../lib/analytics-page';
import { useAnalyticsPage } from './use-analytics-page';
import { useSessionsGroup } from './use-analytics-view';
import { useSessionAnalyticsQuery } from './use-session-analytics-query';

/**
 * The page of the Sessions tab's table the address asks for: the tab's range
 * and project, the grouping and the page; one object per change of any of them.
 */
export function useSessionAnalyticsBreakdownQuery(): SessionAnalyticsBreakdownQuery {
  const range = useSessionAnalyticsQuery();
  const { group } = useSessionsGroup();
  const { page } = useAnalyticsPage();
  return useMemo(
    () => ({ ...range, group, page, limit: ANALYTICS_PAGE_SIZE }),
    [range, group, page],
  );
}
