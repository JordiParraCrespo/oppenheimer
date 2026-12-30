import { useTranslation } from 'react-i18next';
import { AiPageState } from '../../ai-page-state/ai-page-state';
import { TOOL_FIGURES } from '../../lib/kpi-figures';
import { AiTools } from './ai-tools';
import { ToolsTableSkeleton } from './tools-table-skeleton';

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
