import { PageHeaderMeta, Skeleton } from '@oppenheimer/design-system-web';
import { QueryState } from '@oppenheimer/frontend-web';
import { useTranslation } from 'react-i18next';
import { AnalyticsSkeleton } from '../components/analytics-skeleton';
import { useAnalyticsRange } from '../hooks/use-analytics-range';
import { AnalyticsOverview } from '../sections/analytics-overview';

/**
 * Analytics' GitHub tab. The overview reads the period
 * under Suspense; this draws its placeholder — the real header and range,
 * the panels in outline — and a first failure.
 */
export function PullRequestAnalyticsScreen() {
  const { t } = useTranslation();
  const { range } = useAnalyticsRange();
  return (
    <QueryState>
      <QueryState.Pending>
        <PageHeaderMeta indent={false}>
          <Skeleton shape="sm" className="h-2.5 w-80" />
        </PageHeaderMeta>
        <AnalyticsSkeleton range={range} />
      </QueryState.Pending>
      <QueryState.Error fallback={t('pullRequests.analytics.loadFailed')} />
      <QueryState.Data>
        <AnalyticsOverview />
      </QueryState.Data>
    </QueryState>
  );
}
