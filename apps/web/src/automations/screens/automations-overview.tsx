import { QueryState } from '@oppenheimer/frontend-web';
import { useNavigate } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { useListFilters } from '../hooks/use-list-filters';
import { automationColumns } from '../lib/automation-view';
import { OverviewTop } from '../overview-top/overview-top';
import { RunHistoryCard } from '../run-history-card/run-history-card';
import { RunHistorySkeleton } from '../run-history-card/run-history-card-skeleton';
import { AutomationsTable } from '../tables/automations-table/automations-table';
import { TableSkeleton } from '../tables/table-skeleton';

/**
 * The overview on its Automations tab: the tabs, the run history (whose
 * header links to the Runs tab), the table, which reads the automations
 * under Suspense. The bots' routines are their own tab.
 */
export function AutomationsOverviewScreen() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { state } = useListFilters('automations');
  return (
    <>
      <OverviewTop />
      <QueryState>
        <QueryState.Pending>
          <RunHistorySkeleton link />
        </QueryState.Pending>
        <QueryState.Error fallback={t('automations.history.loadFailed')} />
        <QueryState.Data>
          <RunHistoryCard onOpenRuns={() => navigate({ to: '/automations/runs' })} />
        </QueryState.Data>
      </QueryState>
      <QueryState>
        <QueryState.Pending>
          <TableSkeleton status={state.status} columns={automationColumns(t)} />
        </QueryState.Pending>
        <QueryState.Error fallback={t('automations.page.loadFailed')} />
        <QueryState.Data>
          <AutomationsTable />
        </QueryState.Data>
      </QueryState>
    </>
  );
}
