import type { ToolAnalyticsBreakdownQuery } from '@oppenheimer/frontend-consumer';
import { useSearchPage } from '@oppenheimer/frontend-web';
import { useMemo } from 'react';
import { useToolAnalyticsQuery } from '../../../hooks/use-tool-analytics-query';
import { ANALYTICS_PAGE_SIZE } from '../../../lib/analytics-page';

/**
 * The page of the Tools page's table the address asks for: the page's range
 * and project, and the page; one object per change of either.
 */
export function useToolAnalyticsBreakdownQuery(): ToolAnalyticsBreakdownQuery {
  const range = useToolAnalyticsQuery();
  const { page } = useSearchPage();
  return useMemo(() => ({ ...range, page, limit: ANALYTICS_PAGE_SIZE }), [range, page]);
}
