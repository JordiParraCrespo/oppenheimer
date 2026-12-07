'use client';

import type { AnalyticsQuery } from '../modules/analytics/analytics';
import type { SessionAnalyticsQuery } from '../modules/analytics/session-analytics';

export const analyticsKeys = {
  all: ['analytics'] as const,
  reads: () => [...analyticsKeys.all, 'read'] as const,
  readOf: (query: AnalyticsQuery) => [...analyticsKeys.reads(), query] as const,
  /** The Sessions tab's reads: one per range, day, zone and project. */
  sessions: () => [...analyticsKeys.all, 'sessions'] as const,
  sessionsOf: (query: SessionAnalyticsQuery) => [...analyticsKeys.sessions(), query] as const,
};
