import { useTranslation } from 'react-i18next';
import { AiPageState } from '../sections/ai-page-state';
import { AiTools } from '../sections/ai-tools';

/** AI's Tools page: the tools read under Suspense. */
export function AnalyticsToolsScreen() {
  const { t } = useTranslation();
  return (
    <AiPageState
      skeleton={{
        tiles: [
          t('analytics.cards.tools'),
          t('analytics.ai.tools.failed'),
          t('analytics.ai.tools.used'),
          t('analytics.ai.tools.newTools'),
        ],
        charts: [t('analytics.ai.tools.callsTitle'), t('analytics.ai.tools.serversTitle')],
        table: t('analytics.ai.tools.tableTitle'),
      }}
      loadFailed={t('analytics.ai.tools.loadFailed')}
    >
      <AiTools />
    </AiPageState>
  );
}
