import { createFileRoute } from '@tanstack/react-router';
import { workAnalyticsSearchSchema } from '@/features/tasks/lib/work-analytics';
import { WorkAnalyticsScreen } from '@/features/tasks/screens/work-analytics';

/**
 * Analytics' Work tab: how tasks, milestones and the To do list moved over
 * the range, for every project or the one in `?project=`; `?page=` is the
 * page of its open milestones.
 */
export const Route = createFileRoute('/_authenticated/analytics/work')({
  validateSearch: workAnalyticsSearchSchema,
  component: WorkAnalyticsScreen,
});
