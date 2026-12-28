import { QueryState } from '@oppenheimer/frontend-web';
import { getRouteApi } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { StartSessionDialog } from '../../dialogs/start-session/start-session';
import { TaskDialog } from '../../dialogs/task/task';
import { closingTask, NEW_TASK, startingSession } from '../../lib/board-search';
import { PlanFilters } from '../../plan-filters/plan-filters';
import { BoardColumns } from './board-columns/board-columns';
import { BoardHeader } from './board-header';
import { BoardSkeleton } from './board-skeleton';
import { useBoardFilter } from './hooks/use-board-filter';
import { useNewTaskShortcut } from './hooks/use-new-task-shortcut';

const board = getRouteApi('/_authenticated/plan/');

/**
 * Plan's board (the 2026-10-13 `Tasks` frame): the header, the Project and
 * Milestone filters, the four columns, and the two dialogs the address opens.
 * Each part reads what it draws; this screen lays them out and draws the
 * columns' placeholder and first failure.
 */
export function BoardScreen() {
  const { t } = useTranslation();
  const navigate = board.useNavigate();
  const { task, start } = board.useSearch();
  const filter = useBoardFilter();
  const openNew = () => navigate({ search: (previous) => ({ ...previous, task: NEW_TASK }) });
  useNewTaskShortcut(openNew);

  return (
    // The page is the shell's (`plan.tsx` declares its measure); the board's
    // scroller reaches through its gutter on its own.
    <div className="flex flex-col gap-7">
      <BoardHeader onNew={openNew} />
      <PlanFilters view="board" />
      <QueryState>
        <QueryState.Pending>
          <BoardSkeleton />
        </QueryState.Pending>
        <QueryState.Error fallback={t('tasks.board.loadFailed')} />
        <QueryState.Data>
          <BoardColumns />
        </QueryState.Data>
      </QueryState>
      <TaskDialog
        open={task}
        filter={filter}
        onClose={() => navigate({ search: closingTask })}
        onStartSession={(id) => navigate({ search: startingSession(id) })}
      />
      <StartSessionDialog
        taskId={start}
        onClose={() => navigate({ search: (previous) => ({ ...previous, start: undefined }) })}
      />
    </div>
  );
}
