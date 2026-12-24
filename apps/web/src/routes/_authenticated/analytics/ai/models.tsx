import { createFileRoute } from '@tanstack/react-router';
import { AnalyticsModelsScreen } from '@/analytics/screens/analytics-models/analytics-models';

/** The AI tab's Models page: each model's tokens, cost, messages and cache hit rate over the range. */
export const Route = createFileRoute('/_authenticated/analytics/ai/models')({
  component: AnalyticsModelsScreen,
});
