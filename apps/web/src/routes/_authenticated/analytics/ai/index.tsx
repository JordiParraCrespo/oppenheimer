import { createFileRoute } from '@tanstack/react-router';
import { analyticsAiSearchSchema } from '@/features/analytics/lib/analytics-search';
import { AnalyticsScreen } from '@/features/analytics/screens/analytics';

/**
 * Analytics' AI tab: your time on sessions, and your agents' tokens, cost at
 * API prices, plan share, models and tools over the range; `?group=` is how
 * its table groups.
 */
export const Route = createFileRoute('/_authenticated/analytics/ai')({
  validateSearch: analyticsAiSearchSchema,
  component: AnalyticsScreen,
});
