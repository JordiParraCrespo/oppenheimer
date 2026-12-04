'use client';

import { useSuspenseQuery } from '@oppenheimer/frontend-core/react';
import type { Analytics, AnalyticsQuery } from '../modules/analytics/analytics';
import { analyticsKeys } from './analytics.keys';
import { useConsumerApp } from './context';

/**
 * Analytics for a range under a Suspense `QueryState`: one project's when the
 * query names one. Each range is its own read, so a range picked twice is
 * answered from the cache.
 */
export function useSuspenseAnalytics(query: AnalyticsQuery) {
  const app = useConsumerApp();
  return useSuspenseQuery<Analytics>({
    queryKey: analyticsKeys.readOf(query),
    queryFn: () => app.analytics.find(query),
  });
}
