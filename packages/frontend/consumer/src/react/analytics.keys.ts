'use client';

import type { LimitAnalyticsQuery, ToolAnalyticsQuery } from '../modules/analytics/ai-pages';
import type { AnalyticsQuery } from '../modules/analytics/analytics';
import type { SessionAnalyticsQuery } from '../modules/analytics/session-analytics';

export const analyticsKeys = {
  all: ['analytics'] as const,
  reads: () => [...analyticsKeys.all, 'read'] as const,
  readOf: (query: AnalyticsQuery) => [...analyticsKeys.reads(), query] as const,
  /** The Sessions tab's reads: one per range, day, zone and project. */
  sessions: () => [...analyticsKeys.all, 'sessions'] as const,
  sessionsOf: (query: SessionAnalyticsQuery) => [...analyticsKeys.sessions(), query] as const,
  /** AI's Tools page: one per range, day, zone and project. */
  toolsOf: (query: ToolAnalyticsQuery) => [...analyticsKeys.all, 'tools', query] as const,
  /** AI's Limits page: one per range, day and zone. */
  limitsOf: (query: LimitAnalyticsQuery) => [...analyticsKeys.all, 'limits', query] as const,
};
