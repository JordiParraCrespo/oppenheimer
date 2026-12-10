import { useTranslation } from 'react-i18next';
import { ToolsTableSkeleton } from '../components/tools-table-skeleton';
import { TOOL_FIGURES } from '../lib/kpi-figures';
import { AiPageState } from '../sections/ai-page-state';
import { AiTools } from '../sections/ai-tools';

/** AI's Tools page: the tools read under Suspense. */
export function AnalyticsToolsScreen() {
  const { t } = useTranslation();
  return (
    <AiPageState
      skeleton={{
        tiles: TOOL_FIGURES,
        charts: [t('analytics.ai.tools.callsTitle'), t('analytics.ai.tools.serversTitle')],
        children: <ToolsTableSkeleton />,
      }}
      loadFailed={t('analytics.ai.tools.loadFailed')}
    >
      <AiTools />
    </AiPageState>
  );
}
