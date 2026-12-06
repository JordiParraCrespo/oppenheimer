import { createFileRoute } from '@tanstack/react-router';
import { analyticsSearchSchema } from '@/features/analytics/lib/analytics-search';
import { AnalyticsTabsScreen } from '@/features/analytics/screens/analytics-tabs';

/**
 * Analytics: one page of its own beside the rail, with no sidebar, in tabs
 * (AI, GitHub), each a route under this one. The range lives here, in the
 * address, so every tab reads the same one and switching keeps it.
 */
export const Route = createFileRoute('/_authenticated/analytics')({
  validateSearch: analyticsSearchSchema,
  staticData: { pane: 'wide', sidebar: 'none' },
  component: AnalyticsTabsScreen,
});
