import { EditorPageBack } from '@oppenheimer/design-system-web';
import { useSuspenseAutomation } from '@oppenheimer/frontend-consumer/react';
import { ErrorAlert, QueryState } from '@oppenheimer/frontend-web';
import { Link } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { RunHistoryCard } from '../../run-history-card/run-history-card';
import { RunHistorySkeleton } from '../../run-history-card/run-history-card-skeleton';
import {
  useRunHistoryRange,
  useRunPeriodLabel,
} from '../../tables/runs-table/hooks/use-run-period-label';
import { useRunsFilters } from '../../tables/runs-table/hooks/use-runs-filters';
import { DEFAULT_RUN_RANGE } from '../../tables/runs-table/lib/runs-search';
import { RunsTable } from '../../tables/runs-table/runs-table';
import { RunsSkeleton } from '../../tables/runs-table/runs-table-skeleton';
import { AutomationHeader } from './automation-header';

/**
 * An automation's page once it is there, in `AutomationScreen`'s
 * `QueryState.Data`: Back, its header, its run history and its runs. It reads
 * the automation under Suspense; the sections under it read their own data
 * by its id. A refetch that fails keeps the page and says so above it.
 */
export function AutomationDetail({ automationId }: { automationId: string }) {
  const { t } = useTranslation();
  const { data: automation, error } = useSuspenseAutomation(automationId);
  const { state } = useRunsFilters({ automationId });
  const period = useRunPeriodLabel(state);
  const historyRange = useRunHistoryRange(state);

  return (
    <div className="flex flex-col gap-4">
      <EditorPageBack render={<Link to="/automations" />}>
        {t('automations.detail.back')}
      </EditorPageBack>
      <ErrorAlert error={error} fallback={t('automations.detail.loadFailed')} />
      <AutomationHeader automation={automation} />
      <QueryState>
        <QueryState.Pending>
          <RunHistorySkeleton range={historyRange} />
        </QueryState.Pending>
        <QueryState.Error fallback={t('automations.history.loadFailed')} />
        <QueryState.Data>
          <RunHistoryCard
            automationId={automationId}
            period={{ ...state.days, label: historyRange }}
          />
        </QueryState.Data>
      </QueryState>
      <QueryState>
        <QueryState.Pending>
          <RunsSkeleton
            status={state.status}
            period={period}
            dirty={state.range !== DEFAULT_RUN_RANGE}
          />
        </QueryState.Pending>
        <QueryState.Error fallback={t('automations.runs.loadFailed')} />
        <QueryState.Data>
          <RunsTable automationId={automationId} />
        </QueryState.Data>
      </QueryState>
    </div>
  );
}
