import { useTranslation } from 'react-i18next';
import { AiPageState } from '../../ai-page-state/ai-page-state';
import { AiChartPanelSkeleton } from '../../components/ai-chart-panel-skeleton';
import { MODEL_FIGURES } from '../../lib/kpi-figures';
import { AiModels } from './ai-models';
import { ModelsTableSkeleton } from './models-table-skeleton';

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
