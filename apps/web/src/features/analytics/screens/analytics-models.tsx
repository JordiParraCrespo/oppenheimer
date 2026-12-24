import { useTranslation } from 'react-i18next';
import { AiChartPanelSkeleton } from '../components/ai-chart-panel-skeleton';
import { ModelsTableSkeleton } from '../components/models-table-skeleton';
import { MODEL_FIGURES } from '../lib/kpi-figures';
import { AiModels } from '../sections/ai-models';
import { AiPageState } from '../sections/ai-page-state';

/** AI's Models page: the models read under Suspense. */
export function AnalyticsModelsScreen() {
  const { t } = useTranslation();
  return (
    <AiPageState
      skeleton={{
        tiles: MODEL_FIGURES,
        charts: [t('analytics.ai.models.tokensTitle'), t('analytics.ai.models.costTitle')],
        children: (
          <>
            <AiChartPanelSkeleton title={t('analytics.ai.models.cacheTitle')} />
            <ModelsTableSkeleton title={t('analytics.ai.models.tableTitle')} />
          </>
        ),
      }}
      loadFailed={t('analytics.ai.models.loadFailed')}
    >
      <AiModels />
    </AiPageState>
  );
}
