import { PageHeaderMeta, Skeleton } from '@oppenheimer/design-system-web';
import { QueryState } from '@oppenheimer/frontend-web';
import { useTranslation } from 'react-i18next';
import { AiPageSkeleton } from '../components/ai-page-skeleton';
import { useAnalyticsProject } from '../hooks/use-analytics-project';
import { useAnalyticsRange } from '../hooks/use-analytics-view';
import { AiTools } from '../sections/ai-tools';

/**
 * AI's Tools page: the tools read under Suspense; this draws its placeholder
 * and a first failure, under the header the tabs share.
 *
 * The boundary is keyed by the range and project: a failure is kept until
 * Retry, and another pick should read that one rather than show the old error.
 */
export function AnalyticsToolsScreen() {
  const { t } = useTranslation();
  const { range } = useAnalyticsRange();
  const { projectId } = useAnalyticsProject();
  return (
    <QueryState key={`${range}:${projectId ?? 'all'}`}>
      <QueryState.Pending>
        <PageHeaderMeta indent={false}>
          <Skeleton shape="sm" className="h-2.5 w-64" />
        </PageHeaderMeta>
        <AiPageSkeleton
          tiles={[
            t('analytics.cards.tools'),
            t('analytics.ai.tools.failed'),
            t('analytics.ai.tools.used'),
            t('analytics.ai.tools.newTools'),
          ]}
          charts={[t('analytics.ai.tools.callsTitle'), t('analytics.ai.tools.serversTitle')]}
          table={t('analytics.ai.tools.tableTitle')}
        />
      </QueryState.Pending>
      <QueryState.Error fallback={t('analytics.ai.tools.loadFailed')} />
      <QueryState.Data>
        <AiTools />
      </QueryState.Data>
    </QueryState>
  );
}
