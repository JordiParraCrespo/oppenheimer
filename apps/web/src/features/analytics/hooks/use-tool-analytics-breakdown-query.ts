import type { ToolAnalyticsBreakdownQuery } from '@oppenheimer/frontend-consumer';
import { useMemo } from 'react';
import { ANALYTICS_PAGE_SIZE } from '../lib/analytics-page';
import { useAnalyticsPage } from './use-analytics-page';
import { useToolAnalyticsQuery } from './use-tool-analytics-query';

/**
 * The page of the Tools page's table the address asks for: the page's range
 * and project, and the page; one object per change of either.
 */
export function useToolAnalyticsBreakdownQuery(): ToolAnalyticsBreakdownQuery {
  const range = useToolAnalyticsQuery();
  const { page } = useAnalyticsPage();
  return useMemo(() => ({ ...range, page, limit: ANALYTICS_PAGE_SIZE }), [range, page]);
}
