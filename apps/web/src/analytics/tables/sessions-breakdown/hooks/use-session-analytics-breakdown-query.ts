import type { SessionAnalyticsBreakdownQuery } from '@oppenheimer/frontend-consumer';
import { useSearchPage } from '@oppenheimer/frontend-web';
import { useMemo } from 'react';
import { useSessionsGroup } from '../../../hooks/use-analytics-view';
import { useSessionAnalyticsQuery } from '../../../hooks/use-session-analytics-query';
import { ANALYTICS_PAGE_SIZE } from '../../../lib/analytics-page';

/**
 * The page of the Sessions tab's table the address asks for: the tab's range
 * and project, the grouping and the page; one object per change of any of them.
 */
export function useSessionAnalyticsBreakdownQuery(): SessionAnalyticsBreakdownQuery {
  const range = useSessionAnalyticsQuery();
  const { group } = useSessionsGroup();
  const { page } = useSearchPage();
  return useMemo(
    () => ({ ...range, group, page, limit: ANALYTICS_PAGE_SIZE }),
    [range, group, page],
  );
}
