import { Panel } from '@oppenheimer/design-system-web';
import { useTranslation } from 'react-i18next';
import { ToolsBreakdownSkeleton } from '../../tables/ai-tools-breakdown/ai-tools-breakdown-skeleton';

/** The every-tool table's panel before the Tools page answers. */
export function ToolsTableSkeleton() {
  const { t } = useTranslation();
  return (
    <Panel title={t('analytics.ai.tools.tableTitle')}>
      <ToolsBreakdownSkeleton />
    </Panel>
  );
}
