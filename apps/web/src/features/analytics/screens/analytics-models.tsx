import { useTranslation } from 'react-i18next';
import { AiModels } from '../sections/ai-models';
import { AiPageState } from '../sections/ai-page-state';

/** AI's Models page: the models read under Suspense. */
export function AnalyticsModelsScreen() {
  const { t } = useTranslation();
  return (
    <AiPageState
      skeleton={{
        tiles: [
          t('analytics.ai.models.used'),
          t('analytics.ai.models.top'),
          t('analytics.cards.cost'),
          t('analytics.ai.efficiency.cacheHit'),
        ],
        charts: [t('analytics.ai.models.tokensTitle'), t('analytics.ai.models.costTitle')],
        table: t('analytics.ai.models.tableTitle'),
      }}
      loadFailed={t('analytics.ai.models.loadFailed')}
    >
      <AiModels />
    </AiPageState>
  );
}
