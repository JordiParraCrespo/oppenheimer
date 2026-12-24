import type { ErrorDefinition } from '@oppenheimer/frontend-core/kernel';

/** Client-side fallbacks, used only when the API answered with no problem document. */
export const AnalyticsErrors = {
  FETCH_FAILED: { code: 'ANALYTICS_CLIENT_001', message: 'Failed to load analytics' },
} as const satisfies Record<string, ErrorDefinition>;
