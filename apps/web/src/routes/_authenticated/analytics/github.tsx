import { createFileRoute } from '@tanstack/react-router';
import { AnalyticsProjectMeta } from '@/analytics/analytics-project-meta/analytics-project-meta';
import { PullRequestAnalyticsScreen } from '@/pull-requests/screens/pull-request-analytics/pull-request-analytics';

/** Analytics' GitHub tab: the watched repositories' pull requests and reviews over the range. */
export const Route = createFileRoute('/_authenticated/analytics/github')({
  component: GitHubTab,
});

/**
 * Route composition: the pull requests feature draws the tab, and the
 * Analytics feature, which owns the project picker, names the project it is
 * narrowed to. The two features never import each other.
 */
function GitHubTab() {
  return <PullRequestAnalyticsScreen projectMeta={<AnalyticsProjectMeta />} />;
}
