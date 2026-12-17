import { QueryState } from '@oppenheimer/frontend-web';
import { useTranslation } from 'react-i18next';
import { RunHistorySkeleton } from '../components/run-history-skeleton';
import { RunsSkeleton } from '../components/runs-skeleton';
import { useRunHistoryRange, useRunPeriodLabel } from '../hooks/use-run-period-label';
import { useRunsFilters } from '../hooks/use-runs-filters';
import { DEFAULT_RUN_RANGE } from '../lib/runs-search';
import { OverviewTop } from '../sections/overview-top';
import { RunHistoryCard } from '../sections/run-history-card';
import { RunsTable } from '../sections/runs-table';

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
