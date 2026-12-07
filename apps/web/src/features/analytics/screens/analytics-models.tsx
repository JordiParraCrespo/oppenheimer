import { PageHeaderMeta, Skeleton } from '@oppenheimer/design-system-web';
import { QueryState } from '@oppenheimer/frontend-web';
import { useTranslation } from 'react-i18next';
import { AiPageSkeleton } from '../components/ai-page-skeleton';
import { AiModels } from '../sections/ai-models';

/**
 * AI's Models page: the models read under Suspense; this draws its
 * placeholder and a first failure, under the header the tabs share.
 */
export function AnalyticsModelsScreen() {
  const { t } = useTranslation();
  return (
    <QueryState>
      <QueryState.Pending>
        <PageHeaderMeta indent={false}>
          <Skeleton shape="sm" className="h-2.5 w-64" />
        </PageHeaderMeta>
        <AiPageSkeleton
          tiles={[
            t('analytics.ai.models.used'),
            t('analytics.ai.models.top'),
            t('analytics.cards.cost'),
            t('analytics.ai.efficiency.cacheHit'),
          ]}
          charts={[t('analytics.ai.models.tokensTitle'), t('analytics.ai.models.costTitle')]}
          table={t('analytics.ai.models.tableTitle')}
        />
      </QueryState.Pending>
      <QueryState.Error fallback={t('analytics.ai.models.loadFailed')} />
      <QueryState.Data>
        <AiModels />
      </QueryState.Data>
    </QueryState>
  );
}
