import { createFileRoute } from '@tanstack/react-router';
import { analyticsAiSearchSchema } from '@/features/analytics/lib/analytics-search';
import { AnalyticsScreen } from '@/features/analytics/screens/analytics';

/**
 * The AI tab's Overview: your time on sessions, and the agents' and bots'
 * tokens, cost at API prices, plan share, models and tools over the range,
 * split by source; `?group=` is how its table groups.
 */
export const Route = createFileRoute('/_authenticated/analytics/ai/')({
  validateSearch: analyticsAiSearchSchema,
  component: AnalyticsScreen,
});
