import { useNow } from '@oppenheimer/design-system-web';
import type { PullRequestAnalyticsRange } from '@oppenheimer/frontend-consumer';
import { todayIn } from '@oppenheimer/frontend-web';
import { useNavigate, useSearch } from '@tanstack/react-router';

/**
 * Analytics' shared ranges, as the pull request read names them. Its window is
 * hours back from now, so it has no yesterday and no picked days: on this tab
 * those read as 7 days, which the header lights.
 */
const RANGE_OF: Partial<Record<string, PullRequestAnalyticsRange>> = {
  today: 'today',
  d7: 'week',
  d30: 'month',
  d90: 'quarter',
};

/**
 * The GitHub tab's range and project: the ones every Analytics tab shares,
 * in the address (7 days and every project when it names none), as
 * `GET /pulls/analytics` takes them. The header changes them; this tab only
 * reads them, and drops a project the read cannot find. `today` is the
 * reader's calendar day, checked each minute, which the read is keyed by.
 */
export function useAnalyticsRange(): {
  range: PullRequestAnalyticsRange;
  today: string;
  projectId: string | undefined;
  showAllProjects: () => void;
} {
  const search = useSearch({ from: '/_authenticated/analytics' });
  const navigate = useNavigate();
  return {
    range: (search.from ? undefined : RANGE_OF[search.range ?? 'd7']) ?? 'week',
    today: todayIn(useNow(60_000)),
    projectId: search.project,
    showAllProjects: () =>
      void navigate({
        to: '.',
        search: (previous: Record<string, unknown>) => ({ ...previous, project: undefined }),
        replace: true,
      }),
  };
}
