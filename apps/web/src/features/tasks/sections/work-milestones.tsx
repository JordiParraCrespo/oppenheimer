import { Panel } from '@oppenheimer/design-system-web';
import { QueryState } from '@oppenheimer/frontend-web';
import { useTranslation } from 'react-i18next';
import { WorkRowsSkeleton } from '../components/work-rows-skeleton';
import { useWorkAnalyticsQuery } from '../hooks/use-work-analytics-query';
import { WorkMilestonesPage } from './work-milestones-page';

/**
 * The open milestones, late ones first, one page at a time from the API. The
 * panel stays put while a page loads; the rows are a read of their own, so a
 * failure here leaves the rest of the tab.
 */
export function WorkMilestones({ locale }: { locale: string }) {
  const { t } = useTranslation();
  const { from, to, projectId } = useWorkAnalyticsQuery();
  return (
    <Panel title={t('analytics.work.milestones.title')} meta={t('analytics.work.milestones.meta')}>
      {/* Keyed by what was asked: a failure is kept until Retry, and another range reads afresh. */}
      <QueryState key={`${from}:${to}:${projectId ?? 'all'}`}>
        <QueryState.Pending>
          <WorkRowsSkeleton />
        </QueryState.Pending>
        <QueryState.Error fallback={t('analytics.work.milestones.loadFailed')} />
        <QueryState.Data>
          <WorkMilestonesPage locale={locale} />
        </QueryState.Data>
      </QueryState>
    </Panel>
  );
}
