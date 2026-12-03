import { useSortableGroups } from '@oppenheimer/design-system-web';
import { useEffect, useEffectEvent, useState } from 'react';
import { inStoredOrder, pinnedOrder, rememberTodoOrder, storedTodoOrder } from '../lib/todo-order';

/** The `SortableGroup` id a day's To do sits in. */
export const TODO_GROUP = 'todo';

/**
 * A day's To do in the reader's order, pinned: a row stays where it was first
 * drawn. A tick, a session starting or ending, or a new rank on the board
 * never moves it; a task new to the day joins at the foot; only a drag
 * moves a row. The drag layer hands back the new order on the drop (and the
 * old one on a cancel). The order is kept on this device, per day, the rows
 * a project filter hides keeping their places (`pinnedOrder`). Spread
 * `handlers` on the list's `DragProvider`.
 */
export function useTodoOrder(day: string, today: string, ids: readonly string[]) {
  const [pinned, setPinned] = useState(() => ({ day, ids: storedTodoOrder(day) }));
  const current = pinned.day === day ? pinned.ids : storedTodoOrder(day);
  const order = inStoredOrder(ids, current);
  // The one write: the next order, drawn now and kept on this device when `save` (a drag mid-move is not).
  const commit = (next: string[], save: boolean) => {
    setPinned({ day, ids: next });
    if (save) rememberTodoOrder(day, next, today);
  };
  const pinNewcomers = useEffectEvent((next: string) => commit(next.split('\n'), true));
  const known = new Set(current);
  const unpinned = order.some((id) => !known.has(id)) ? pinnedOrder(current, order).join('\n') : '';
  // Pins a task new to the day in this device's storage, where it is drawn: at the foot.
  useEffect(() => {
    if (unpinned) pinNewcomers(unpinned);
  }, [unpinned]);
  const handlers = useSortableGroups({ [TODO_GROUP]: order }, (next, { settled }) =>
    commit(pinnedOrder(current, next[TODO_GROUP] ?? order), settled),
  );
  return { order, handlers };
}
