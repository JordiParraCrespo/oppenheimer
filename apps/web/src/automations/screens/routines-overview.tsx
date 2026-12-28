import { QueryState } from '@oppenheimer/frontend-web';
import { useTranslation } from 'react-i18next';
import { useListFilters } from '../hooks/use-list-filters';
import { botRoutineColumns } from '../lib/automation-view';
import { OverviewTop } from '../overview-top/overview-top';
import { BotRoutinesTable } from '../tables/bot-routines-table/bot-routines-table';
import { TableSkeleton } from '../tables/table-skeleton';

/** The overview on its Bot routines tab: the tabs and every bot's routines. */
export function RoutinesOverviewScreen() {
  const { t } = useTranslation();
  const { state } = useListFilters('routines');
  return (
    <>
      <OverviewTop />
      <QueryState>
        <QueryState.Pending>
          <TableSkeleton status={state.status} columns={botRoutineColumns(t)} />
        </QueryState.Pending>
        <QueryState.Error fallback={t('automations.routines.loadFailed')} />
        <QueryState.Data>
          <BotRoutinesTable />
        </QueryState.Data>
      </QueryState>
    </>
  );
}
