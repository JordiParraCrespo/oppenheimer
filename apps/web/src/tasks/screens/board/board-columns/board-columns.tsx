import {
  DragProvider,
  SortableItem,
  TaskBoard,
  TaskColumn,
  TaskMarquee,
} from '@oppenheimer/design-system-web';
import type { TaskEntity } from '@oppenheimer/frontend-consumer';
import { useMoveTask } from '@oppenheimer/frontend-consumer/react';
import { ErrorAlert, useDragLabels } from '@oppenheimer/frontend-web';
import { TASK_STATUSES } from '@oppenheimer/shared/schemas/task';
import { useDeferredValue } from 'react';
import { useTranslation } from 'react-i18next';
import { useBoardFilter } from '../hooks/use-board-filter';
import { BoardCard } from './board-card';
import { BoardSelection } from './board-selection';
import { ColumnFoot } from './column-foot';
import { useBoardCards } from './hooks/use-board-cards';
import { useBoardDrag } from './hooks/use-board-drag';
import { useBoardMarquee } from './hooks/use-board-marquee';
import { useBulkMove } from './hooks/use-bulk-move';
import { useCardActions } from './hooks/use-card-actions';
import { useCardSelection } from './hooks/use-card-selection';
import { useQuickAdd } from './hooks/use-quick-add';
import { droppedMoves } from './lib/card-selection';

/**
 * The four columns on the design system's board: cards in board order,
 * dragged within and across columns on the drag layer (`useBoardDrag`), ticked
 * to Done and back (`useCardActions`), added at a column's foot
 * (`useQuickAdd`). A drop moves the card at once and the server's answer
 * settles it; a refused move puts it back and says why above the columns. Each
 * column reads its own first page, narrowed as the board is, and its head
 * counts every card the column holds, as the API counts them. It reads under
 * Suspense (`useBoardCards`), in the screen's `QueryState`; a refetch that
 * fails keeps the columns and says so above them.
 *
 * Cards can be picked to act on together (`useCardSelection`): ⌘/Ctrl-click
 * toggles one, Shift-click takes the run from the last one toggled, and while
 * any are picked a plain click toggles too, and a drag from the board's empty
 * space draws a rectangle that picks every card it touches
 * (`useBoardMarquee`). Dragging a picked card brings the others along under
 * it. What the picked cards can do is `BoardSelection`; Escape leaves the
 * selection as well.
 */
export function BoardColumns() {
  const { t } = useTranslation();
  const dragLabels = useDragLabels();
  // The columns on screen stay while a new filter's first pages load.
  const filter = useDeferredValue(useBoardFilter());
  const cards = useBoardCards(filter);
  const { byId } = cards;
  const move = useMoveTask();
  const bulk = useBulkMove(move);
  const selection = useCardSelection(cards.order);
  const actions = useCardActions(move, selection);
  const drag = useBoardDrag(cards.ids, (next) => bulk.run(droppedMoves(next, selection.picked)));
  const marquee = useBoardMarquee({
    picked: selection.picked,
    onPick: selection.keep,
    onClear: selection.clear,
  });
  const quickAdd = useQuickAdd(filter, cards.milestones, cards.unassignedId);

  const card = (task: TaskEntity, lifted = false) => (
    <BoardCard
      task={task}
      view={cards.viewOf(task)}
      session={cards.sessionOf(task)}
      picked={selection.isPicked(task.id)}
      lifted={lifted}
      actions={actions}
    />
  );

  return (
    <div className="flex flex-col gap-3" onPointerDown={marquee.onPointerDown}>
      <ErrorAlert error={cards.error} fallback={t('tasks.board.loadFailed')} />
      <ErrorAlert
        error={move.error}
        fallback={t('tasks.board.moveFailed')}
        onDismiss={move.reset}
      />
      <ErrorAlert
        error={bulk.error}
        fallback={t('tasks.board.moveFailed')}
        onDismiss={bulk.reset}
      />
      <ErrorAlert
        error={quickAdd.error}
        fallback={t('tasks.board.addFailed')}
        onDismiss={quickAdd.reset}
      />
      <DragProvider
        live
        {...drag.handlers}
        labels={dragLabels}
        overlay={(active) => {
          const task = byId.get(active.id);
          return task ? card(task, true) : null;
        }}
      >
        <TaskBoard data-bleed>
          {TASK_STATUSES.map((status) => {
            const ids = drag.groups[status] ?? [];
            const column = cards.columns[status];
            const label = t(`tasks.columns.${status}`);
            return (
              <TaskColumn
                key={status}
                id={status}
                status={status}
                label={label}
                count={column.total}
                items={ids}
                onAdd={() => quickAdd.open(status)}
                addLabel={t('tasks.board.addTo', { column: label })}
                foot={<ColumnFoot status={status} column={column} quickAdd={quickAdd} />}
              >
                {ids.map((id) => {
                  const task = byId.get(id);
                  return task ? (
                    <SortableItem key={id} id={id} data={{ type: 'task', label: task.title }}>
                      {card(task)}
                    </SortableItem>
                  ) : null;
                })}
              </TaskColumn>
            );
          })}
        </TaskBoard>
      </DragProvider>
      {marquee.box ? <TaskMarquee rect={marquee.box} /> : null}
      <BoardSelection selection={selection} bulk={bulk} byId={byId} />
    </div>
  );
}
