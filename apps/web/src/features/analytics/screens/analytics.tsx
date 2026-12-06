import { Skeleton } from '@oppenheimer/design-system-web';
import { QueryState } from '@oppenheimer/frontend-web';
import { useTranslation } from 'react-i18next';
import { AnalyticsSkeleton } from '../components/analytics-skeleton';
import { AnalyticsHeader } from '../sections/analytics-header';
import { AnalyticsOverview } from '../sections/analytics-overview';

/**
 * Analytics: the overview reads the range under Suspense; this draws its
 * placeholder (the real header and range, the cards and charts in outline)
 * and a first failure.
 */
export function AnalyticsScreen() {
  const { t } = useTranslation();
  return (
    <QueryState>
      <QueryState.Pending>
        <AnalyticsHeader meta={<Skeleton shape="sm" className="h-2.5 w-64" />} />
        <AnalyticsSkeleton />
      </QueryState.Pending>
      <QueryState.Error fallback={t('analytics.loadFailed')} />
      <QueryState.Data>
        <AnalyticsOverview />
      </QueryState.Data>
    </QueryState>
  );
}
