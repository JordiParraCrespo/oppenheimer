import { Panel } from '@oppenheimer/design-system-web';
import { QueryState } from '@oppenheimer/frontend-web';
import { useTranslation } from 'react-i18next';
import { ToolsBreakdownSkeleton } from '../components/tools-breakdown-skeleton';
import { useAnalyticsProject } from '../hooks/use-analytics-project';
import { AiToolsBreakdownTable } from './ai-tools-breakdown-table';

/**
 * Every tool the range called, one page at a time from the API. The panel
 * stays put while a page loads; the rows are a read of their own, so a
 * failure here leaves the figures and the lists above.
 */
export function AiToolsBreakdown({ locale }: { locale: string }) {
  const { t } = useTranslation();
  const { projectId } = useAnalyticsProject();
  return (
    <Panel title={t('analytics.ai.tools.tableTitle')} meta={t('analytics.tools.meta')}>
      {/* Keyed by what was asked: a failure is kept until Retry, and another pick reads afresh. */}
      <QueryState key={projectId ?? 'all'}>
        <QueryState.Pending>
          <ToolsBreakdownSkeleton />
        </QueryState.Pending>
        <QueryState.Error fallback={t('analytics.ai.tools.tableLoadFailed')} />
        <QueryState.Data>
          <AiToolsBreakdownTable locale={locale} />
        </QueryState.Data>
      </QueryState>
    </Panel>
  );
}
