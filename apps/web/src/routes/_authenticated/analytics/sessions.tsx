import { createFileRoute } from '@tanstack/react-router';
import { analyticsSessionsSearchSchema } from '@/analytics/lib/analytics-search';
import { AnalyticsSessionsScreen } from '@/analytics/screens/analytics-sessions/analytics-sessions';

/**
 * Analytics' Sessions tab: what the sessions did over the range, how long the
 * agents worked and waited on you; `?group=` is how its table groups, `?page=`
 * the page of it.
 */
export const Route = createFileRoute('/_authenticated/analytics/sessions')({
  validateSearch: analyticsSessionsSearchSchema,
  component: AnalyticsSessionsScreen,
});
