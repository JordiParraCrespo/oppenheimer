'use client';

import { useSuspenseQuery } from '@oppenheimer/frontend-core/react';
import type {
  LimitAnalytics,
  LimitAnalyticsQuery,
  ToolAnalytics,
  ToolAnalyticsBreakdown,
  ToolAnalyticsBreakdownQuery,
  ToolAnalyticsQuery,
} from '../modules/analytics/ai-pages';
import type {
  Analytics,
  AnalyticsBreakdown,
  AnalyticsBreakdownQuery,
  AnalyticsQuery,
} from '../modules/analytics/analytics';
import type { BotAnalytics, BotAnalyticsQuery } from '../modules/analytics/bot-analytics';
import type {
  SessionAnalytics,
  SessionAnalyticsBreakdown,
  SessionAnalyticsBreakdownQuery,
  SessionAnalyticsQuery,
} from '../modules/analytics/session-analytics';
import { analyticsKeys } from './analytics.keys';
import { useConsumerApp } from './context';
import { usePollWhile } from './live-poll';

/**
 * Analytics for a range under a Suspense `QueryState`: one project's when the
 * query names one. Each range is its own read, so a range picked twice is
 * answered from the cache. Read again every minute while it is on screen,
 * since every range ends today and keeps filling in.
 */
export function useSuspenseAnalytics(query: AnalyticsQuery) {
  const app = useConsumerApp();
  const queryKey = analyticsKeys.readOf(query);
  return useSuspenseQuery<Analytics>({
    queryKey,
    queryFn: () => app.analytics.find(query),
    ...usePollWhile('analytics', queryKey, true),
  });
}

/**
 * One page of the breakdown under a Suspense `QueryState`. Each grouping and
 * page is its own read, polled with the rest of Analytics, since an agent
 * still working keeps adding to today.
 */
export function useSuspenseAnalyticsBreakdown(query: AnalyticsBreakdownQuery) {
  const app = useConsumerApp();
  const queryKey = analyticsKeys.breakdownOf(query);
  return useSuspenseQuery<AnalyticsBreakdown>({
    queryKey,
    queryFn: () => app.analytics.breakdown(query),
    ...usePollWhile('analytics', queryKey, true),
  });
}

/**
 * The Sessions tab over a range under a Suspense `QueryState`: one project's
 * when the query names one. Each range, day, zone and project is its own
 * read; read again every minute while on screen, since an agent still
 * working keeps adding to today.
 */
export function useSuspenseSessionAnalytics(query: SessionAnalyticsQuery) {
  const app = useConsumerApp();
  const queryKey = analyticsKeys.sessionsOf(query);
  return useSuspenseQuery<SessionAnalytics>({
    queryKey,
    queryFn: () => app.analytics.sessions(query),
    ...usePollWhile('analytics', queryKey, true),
  });
}

/**
 * One page of the Sessions tab's table under a Suspense `QueryState`. Each
 * grouping and page is its own read, polled with the rest of Analytics, since
 * an agent still working keeps adding to today.
 */
export function useSuspenseSessionAnalyticsBreakdown(query: SessionAnalyticsBreakdownQuery) {
  const app = useConsumerApp();
  const queryKey = analyticsKeys.sessionsBreakdownOf(query);
  return useSuspenseQuery<SessionAnalyticsBreakdown>({
    queryKey,
    queryFn: () => app.analytics.sessionsBreakdown(query),
    ...usePollWhile('analytics', queryKey, true),
  });
}

/**
 * The Bots tab over a range under a Suspense `QueryState`. Each range, day
 * and zone is its own read; read again every minute while on screen, since a
 * bot at work keeps adding to today.
 */
export function useSuspenseBotAnalytics(query: BotAnalyticsQuery) {
  const app = useConsumerApp();
  const queryKey = analyticsKeys.botsOf(query);
  return useSuspenseQuery<BotAnalytics>({
    queryKey,
    queryFn: () => app.analytics.bots(query),
    ...usePollWhile('analytics', queryKey, true),
  });
}

/**
 * AI's Tools page over a range under a Suspense `QueryState`: one project's
 * when the query names one. Read again every minute while on screen.
 */
export function useSuspenseToolAnalytics(query: ToolAnalyticsQuery) {
  const app = useConsumerApp();
  const queryKey = analyticsKeys.toolsOf(query);
  return useSuspenseQuery<ToolAnalytics>({
    queryKey,
    queryFn: () => app.analytics.tools(query),
    ...usePollWhile('analytics', queryKey, true),
  });
}

/**
 * One page of the Tools page's table under a Suspense `QueryState`. Each page
 * is its own read, polled with the rest of Analytics, since an agent still
 * working keeps adding to today.
 */
export function useSuspenseToolAnalyticsBreakdown(query: ToolAnalyticsBreakdownQuery) {
  const app = useConsumerApp();
  const queryKey = analyticsKeys.toolsBreakdownOf(query);
  return useSuspenseQuery<ToolAnalyticsBreakdown>({
    queryKey,
    queryFn: () => app.analytics.toolsBreakdown(query),
    ...usePollWhile('analytics', queryKey, true),
  });
}

/**
 * AI's Limits page over a range under a Suspense `QueryState`. Read again
 * every minute while on screen, since this week's pace moves with each reading.
 */
export function useSuspenseLimitAnalytics(query: LimitAnalyticsQuery) {
  const app = useConsumerApp();
  const queryKey = analyticsKeys.limitsOf(query);
  return useSuspenseQuery<LimitAnalytics>({
    queryKey,
    queryFn: () => app.analytics.limits(query),
    ...usePollWhile('analytics', queryKey, true),
  });
}
