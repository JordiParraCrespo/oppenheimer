import { createFileRoute } from '@tanstack/react-router';
import { analyticsSearchSchema } from '@/features/analytics/lib/analytics-search';
import { AnalyticsScreen } from '@/features/analytics/screens/analytics';

/**
 * Analytics: your time on sessions, and your agents' tokens, cost at API
 * prices, plan share, models and tools, over a range. A page of its own
 * beside the rail, with no sidebar.
 */
export const Route = createFileRoute('/_authenticated/analytics')({
  validateSearch: analyticsSearchSchema,
  staticData: { pane: 'wide', sidebar: 'none' },
  component: AnalyticsScreen,
});
