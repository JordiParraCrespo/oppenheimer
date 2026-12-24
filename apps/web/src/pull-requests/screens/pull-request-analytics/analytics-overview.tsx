import { PageHeaderMeta } from '@oppenheimer/design-system-web';
import { useSuspensePullRequestAnalytics } from '@oppenheimer/frontend-consumer/react';
import { ErrorAlert, useLocale, viewerTimeZone } from '@oppenheimer/frontend-web';
import { type ReactNode, useDeferredValue } from 'react';
import { useTranslation } from 'react-i18next';
import { AnalyticsPanels } from './analytics-panels/analytics-panels';
import { ProjectNotRead } from './analytics-project-not-read';
import { useAnalyticsRange } from './hooks/use-analytics-range';
import { useReadNotices } from './hooks/use-read-notices';
import { RANGE_DAYS, rangeLabel } from './lib/analytics-view';

/**
 * Analytics: the watched repositories' review period against the one before
 * it — created and merged per day, what you reviewed, the median waits for
 * agent sessions and for people, the lane mix and what holds open pull
 * requests now. Everything is computed live from GitHub on the API.
 *
 * Read under Suspense, in the screen's `QueryState`. The range is read
 * deferred: a new range renders in the background and the period on screen
 * stays until it answers, rather than dropping back to the placeholder. The
 * project is not deferred: the screen keys its `QueryState` by it. A refetch
 * that fails keeps the numbers and says so above them. `projectMeta` heads the
 * meta line: "In <project>" from the Analytics feature, which owns the
 * picker; the route hands it over.
 */
export function AnalyticsOverview({ projectMeta }: { projectMeta?: ReactNode }) {
  const { t } = useTranslation();
  const locale = useLocale();
  const { range, today, projectId } = useAnalyticsRange();
  const settled = useDeferredValue(range);
  const day = useDeferredValue(today);
  const { data, error } = useSuspensePullRequestAnalytics(
    settled,
    viewerTimeZone(),
    day,
    projectId,
  );
  useReadNotices(data.unreadable);

  return (
    <>
      <PageHeaderMeta indent={false}>
        {projectMeta}
        <span>
          <span className="figures text-fg">{rangeLabel(data, locale)}</span>{' '}
          {t('pullRequests.analytics.compared', {
            count: RANGE_DAYS[settled],
          })}
        </span>
      </PageHeaderMeta>
      <ErrorAlert error={error} fallback={t('pullRequests.analytics.loadFailed')} />
      {projectId !== undefined && data.project?.watched === 0 ? (
        <ProjectNotRead projectId={projectId} repositories={data.project.repositories} />
      ) : (
        <AnalyticsPanels data={data} settled={settled} />
      )}
    </>
  );
}
