import { PageHeaderMeta, Skeleton } from '@oppenheimer/design-system-web';
import { QueryState } from '@oppenheimer/frontend-web';
import { useTranslation } from 'react-i18next';
import { SessionsSkeleton } from '../components/sessions-skeleton';
import { useAnalyticsProject } from '../hooks/use-analytics-project';
import { useAnalyticsRange } from '../hooks/use-analytics-view';
import { SessionsOverview } from '../sections/sessions-overview';

/**
 * Analytics' Sessions tab: the overview reads the range under Suspense; this
 * draws its placeholder (the range's line, the tiles and panels in outline)
 * and a first failure, under the header the tabs share.
 *
 * The boundary is keyed by the range and project: a failure is kept until
 * Retry, and another pick should read that one rather than show the old error.
 */
export function AnalyticsSessionsScreen() {
  const { t } = useTranslation();
  const { days } = useAnalyticsRange();
  const { projectId } = useAnalyticsProject();
  return (
    <QueryState key={`${days.from}:${days.to}:${projectId ?? 'all'}`}>
      <QueryState.Pending>
        <PageHeaderMeta indent={false}>
          <Skeleton shape="sm" className="h-2.5 w-64" />
        </PageHeaderMeta>
        <SessionsSkeleton />
      </QueryState.Pending>
      <QueryState.Error fallback={t('analytics.sessions.loadFailed')} />
      <QueryState.Data>
        <SessionsOverview />
      </QueryState.Data>
    </QueryState>
  );
}
