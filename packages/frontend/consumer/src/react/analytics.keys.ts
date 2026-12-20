'use client';

import type {
  LimitAnalyticsQuery,
  ToolAnalyticsBreakdownQuery,
  ToolAnalyticsQuery,
} from '../modules/analytics/ai-pages';
import type { AnalyticsBreakdownQuery, AnalyticsQuery } from '../modules/analytics/analytics';
import type { BotAnalyticsQuery } from '../modules/analytics/bot-analytics';
import type {
  SessionAnalyticsBreakdownQuery,
  SessionAnalyticsQuery,
} from '../modules/analytics/session-analytics';

export const analyticsKeys = {
  all: ['analytics'] as const,
  reads: () => [...analyticsKeys.all, 'read'] as const,
  readOf: (query: AnalyticsQuery) => [...analyticsKeys.reads(), query] as const,
  /** The breakdown's pages: one per range, zone, project, grouping and page. */
  breakdownOf: (query: AnalyticsBreakdownQuery) =>
    [...analyticsKeys.all, 'breakdown', query] as const,
  /** The Sessions tab's reads: one per range, day, zone and project. */
  sessions: () => [...analyticsKeys.all, 'sessions'] as const,
  sessionsOf: (query: SessionAnalyticsQuery) => [...analyticsKeys.sessions(), query] as const,
  /** The Sessions tab's table: one per range, zone, project, grouping and page. */
  sessionsBreakdownOf: (query: SessionAnalyticsBreakdownQuery) =>
    [...analyticsKeys.all, 'sessions-breakdown', query] as const,
  /** The Bots tab's reads: one per range, day and zone. */
  bots: () => [...analyticsKeys.all, 'bots'] as const,
  botsOf: (query: BotAnalyticsQuery) => [...analyticsKeys.bots(), query] as const,
  /** AI's Tools page: one per range, day, zone and project. */
  toolsOf: (query: ToolAnalyticsQuery) => [...analyticsKeys.all, 'tools', query] as const,
  /** The Tools page's table: one per range, zone, project and page. */
  toolsBreakdownOf: (query: ToolAnalyticsBreakdownQuery) =>
    [...analyticsKeys.all, 'tools-breakdown', query] as const,
  /** AI's Limits page: one per range, day and zone. */
  limitsOf: (query: LimitAnalyticsQuery) => [...analyticsKeys.all, 'limits', query] as const,
};
