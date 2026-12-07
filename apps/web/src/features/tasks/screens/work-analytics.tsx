import { PageHeaderMeta, Skeleton } from '@oppenheimer/design-system-web';
import { QueryState } from '@oppenheimer/frontend-web';
import { useTranslation } from 'react-i18next';
import { WorkAnalyticsSkeleton } from '../components/work-analytics-skeleton';
import { useWorkAnalyticsQuery } from '../hooks/use-work-analytics-query';
import { WorkAnalyticsOverview } from '../sections/work-analytics-overview';

/**
 * Analytics' Work tab: the overview reads the range under Suspense; this
 * draws its placeholder (the range's line, the tiles and panels in outline)
 * and a first failure, under the header the tabs share. A failure is kept
 * until Retry, so the boundary is keyed by what was asked: another range or
 * project reads that one rather than showing the old error.
 */
export function WorkAnalyticsScreen() {
  const { t } = useTranslation();
  const query = useWorkAnalyticsQuery();
  return (
    <QueryState key={`${query.from}:${query.to}:${query.projectId ?? 'all'}`}>
      <QueryState.Pending>
        <PageHeaderMeta indent={false}>
          <Skeleton shape="sm" className="h-2.5 w-64" />
        </PageHeaderMeta>
        <WorkAnalyticsSkeleton />
      </QueryState.Pending>
      <QueryState.Error fallback={t('analytics.work.loadFailed')} />
      <QueryState.Data>
        <WorkAnalyticsOverview />
      </QueryState.Data>
    </QueryState>
  );
}
