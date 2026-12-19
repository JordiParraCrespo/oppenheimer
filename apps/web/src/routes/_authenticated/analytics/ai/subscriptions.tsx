import { createFileRoute } from '@tanstack/react-router';
import { AnalyticsSubscriptionsScreen } from '@/features/analytics/screens/analytics-subscriptions';

/** The AI tab's Subscriptions page: the paid plans, what they cost and when each renews. */
export const Route = createFileRoute('/_authenticated/analytics/ai/subscriptions')({
  component: AnalyticsSubscriptionsScreen,
});
