import { QueryState } from '@oppenheimer/frontend-web';
import { useTranslation } from 'react-i18next';
import { OverviewTop } from '../overview-top/overview-top';
import { RunHistoryCard } from '../run-history-card/run-history-card';
import { RunHistorySkeleton } from '../run-history-card/run-history-card-skeleton';
import {
  useRunHistoryRange,
  useRunPeriodLabel,
} from '../tables/runs-table/hooks/use-run-period-label';
import { useRunsFilters } from '../tables/runs-table/hooks/use-runs-filters';
import { DEFAULT_RUN_RANGE } from '../tables/runs-table/lib/runs-search';
import { RunsTable } from '../tables/runs-table/runs-table';
import { RunsSkeleton } from '../tables/runs-table/runs-table-skeleton';

/** The overview on its Runs tab: the tabs, the run history with its legend, every run. */
export function RunsOverviewScreen() {
  const { t } = useTranslation();
  const { state } = useRunsFilters({});
  const period = useRunPeriodLabel(state);
  const historyRange = useRunHistoryRange(state);
  return (
    <>
      <OverviewTop />
      <QueryState>
        <QueryState.Pending>
          <RunHistorySkeleton range={historyRange} />
        </QueryState.Pending>
        <QueryState.Error fallback={t('automations.history.loadFailed')} />
        <QueryState.Data>
          <RunHistoryCard period={{ ...state.days, label: historyRange }} />
        </QueryState.Data>
      </QueryState>
      <QueryState>
        <QueryState.Pending>
          <RunsSkeleton
            status={state.status}
            period={period}
            dirty={state.range !== DEFAULT_RUN_RANGE}
            facets
          />
        </QueryState.Pending>
        <QueryState.Error fallback={t('automations.runs.loadFailed')} />
        <QueryState.Data>
          <RunsTable />
        </QueryState.Data>
      </QueryState>
    </>
  );
}
