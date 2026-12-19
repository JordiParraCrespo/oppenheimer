import { useTranslation } from 'react-i18next';
import { ModelsTableSkeleton } from '../components/models-table-skeleton';
import { SUBSCRIPTION_FIGURES } from '../lib/kpi-figures';
import { AiPageState } from '../sections/ai-page-state';
import { AiSubscriptions } from '../sections/ai-subscriptions';

/** AI's Subscriptions page: the paid plans read under Suspense. */
export function AnalyticsSubscriptionsScreen() {
  const { t } = useTranslation();
  return (
    <AiPageState
      skeleton={{
        tiles: SUBSCRIPTION_FIGURES,
        charts: [],
        children: <ModelsTableSkeleton title={t('analytics.ai.subscriptions.tableTitle')} />,
      }}
      loadFailed={t('analytics.ai.subscriptions.loadFailed')}
    >
      <AiSubscriptions />
    </AiPageState>
  );
}
