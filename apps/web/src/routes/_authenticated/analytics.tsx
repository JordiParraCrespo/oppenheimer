import { createFileRoute } from '@tanstack/react-router';
import { analyticsSearchSchema } from '@/analytics/lib/analytics-search';
import { AnalyticsTabsScreen } from '@/analytics/screens/analytics-tabs/analytics-tabs';

/**
 * Analytics, in tabs (AI, GitHub) listed in its sidebar, each a route under
 * this one. The range lives here, in the
 * address, so every tab reads the same one and switching keeps it.
 */
export const Route = createFileRoute('/_authenticated/analytics')({
  validateSearch: analyticsSearchSchema,
  staticData: { pane: 'wide' },
  component: AnalyticsTabsScreen,
});
