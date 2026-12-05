'use client';

import type { AnalyticsQuery } from '../modules/analytics/analytics';

export const analyticsKeys = {
  all: ['analytics'] as const,
  reads: () => [...analyticsKeys.all, 'read'] as const,
  readOf: (query: AnalyticsQuery) => [...analyticsKeys.reads(), query] as const,
};
