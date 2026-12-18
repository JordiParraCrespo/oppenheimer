import { PageHeaderMeta, Skeleton } from '@oppenheimer/design-system-web';
import { QueryState } from '@oppenheimer/frontend-web';
import { useTranslation } from 'react-i18next';
import { AnalyticsSkeleton } from '../components/analytics-skeleton';
import { useAnalyticsProject } from '../hooks/use-analytics-project';
import { useAnalyticsRange } from '../hooks/use-analytics-view';
import { AnalyticsOverview } from '../sections/analytics-overview';

/**
 * Analytics' AI tab: the overview reads the range under Suspense; this draws
 * its placeholder (the range's line, the cards and charts in outline) and a
 * first failure, under the header the tabs share. A failure is kept until
 * Retry, so the boundary is keyed by what was asked: picking another range or
 * project reads that one rather than showing the old error.
 */
export function AnalyticsScreen() {
  const { t } = useTranslation();
  const { days } = useAnalyticsRange();
  const { projectId } = useAnalyticsProject();
  return (
    <QueryState key={`${days.from}:${days.to}:${projectId ?? 'all'}`}>
      <QueryState.Pending>
        <PageHeaderMeta indent={false}>
          <Skeleton shape="sm" className="h-2.5 w-64" />
        </PageHeaderMeta>
        <AnalyticsSkeleton />
      </QueryState.Pending>
      <QueryState.Error fallback={t('analytics.loadFailed')} />
      <QueryState.Data>
        <AnalyticsOverview />
      </QueryState.Data>
    </QueryState>
  );
}
