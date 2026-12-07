'use client';

import { useSuspenseQuery } from '@oppenheimer/frontend-core/react';
import type { Analytics, AnalyticsQuery } from '../modules/analytics/analytics';
import type { BotAnalytics, BotAnalyticsQuery } from '../modules/analytics/bot-analytics';
import type {
  SessionAnalytics,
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
