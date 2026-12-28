import { createFileRoute } from '@tanstack/react-router';
import { AnalyticsLimitsScreen } from '@/analytics/screens/analytics-limits/analytics-limits';

/** The AI tab's Limits page: the plan's weekly and 5-hour windows over the range, and this week's pace. */
export const Route = createFileRoute('/_authenticated/analytics/ai/limits')({
  component: AnalyticsLimitsScreen,
});
