import { createFileRoute } from '@tanstack/react-router';
import { WorkAnalyticsScreen } from '@/features/tasks/screens/work-analytics';

/**
 * Analytics' Work tab: how tasks, milestones and the To do list moved over
 * the range, for every project or the one in `?project=`.
 */
export const Route = createFileRoute('/_authenticated/analytics/work')({
  component: WorkAnalyticsScreen,
});
