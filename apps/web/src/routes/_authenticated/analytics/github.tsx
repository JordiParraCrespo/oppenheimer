import { createFileRoute } from '@tanstack/react-router';
import { AnalyticsProjectMeta } from '@/analytics/analytics-project-meta/analytics-project-meta';
import { PullRequestAnalyticsScreen } from '@/pull-requests/screens/pull-request-analytics/pull-request-analytics';

/** Analytics' GitHub tab: the watched repositories' pull requests and reviews over the range. */
export const Route = createFileRoute('/_authenticated/analytics/github')({
  component: GitHubTab,
});

/**
 * Route composition: the pull requests module draws the tab, and the
 * Analytics module, which owns the project picker, names the project it is
 * narrowed to. The two modules never import each other.
 */
function GitHubTab() {
  return <PullRequestAnalyticsScreen projectMeta={<AnalyticsProjectMeta />} />;
}
