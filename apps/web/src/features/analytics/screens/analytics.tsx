import { PageHeaderMeta, Skeleton } from '@oppenheimer/design-system-web';
import { QueryState } from '@oppenheimer/frontend-web';
import { useTranslation } from 'react-i18next';
import { AnalyticsSkeleton } from '../components/analytics-skeleton';
import { AnalyticsOverview } from '../sections/analytics-overview';

/**
 * Analytics' AI tab: the overview reads the range under Suspense; this draws
 * its placeholder (the range's line, the cards and charts in outline) and a
 * first failure, under the header the tabs share.
 */
export function AnalyticsScreen() {
  const { t } = useTranslation();
  return (
    <QueryState>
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
