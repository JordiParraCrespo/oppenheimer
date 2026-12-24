import { createFileRoute } from '@tanstack/react-router';
import { AnalyticsBotsScreen } from '@/analytics/screens/analytics-bots/analytics-bots';

/**
 * Analytics' Bots tab: what the bots did on their own over the range, what it
 * cost and how often they needed you. Bots have no project, so it takes none.
 */
export const Route = createFileRoute('/_authenticated/analytics/bots')({
  component: AnalyticsBotsScreen,
});
