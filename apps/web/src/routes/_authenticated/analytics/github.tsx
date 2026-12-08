import { createFileRoute } from '@tanstack/react-router';
import { PullRequestAnalyticsScreen } from '@/features/pull-requests/screens/pull-request-analytics';

/** Analytics' GitHub tab: the watched repositories' pull requests and reviews over the range. */
export const Route = createFileRoute('/_authenticated/analytics/github')({
  component: PullRequestAnalyticsScreen,
});
