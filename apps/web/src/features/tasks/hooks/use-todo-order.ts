import { useSortableGroups } from '@oppenheimer/design-system-web';
import { useEffect, useState } from 'react';
import { inStoredOrder, pinnedOrder, rememberTodoOrder, storedTodoOrder } from '../lib/todo-order';

/** The `SortableGroup` id a day's To do sits in. */
export const TODO_GROUP = 'todo';

interface Pinned {
  day: string;
  ids: readonly string[];
  /** Whether `ids` still has to reach this device's storage. */
  unsaved: boolean;
}

/**
 * A day's To do in the reader's order, pinned: a row stays where it was first
 * drawn. A tick, a session starting or ending, or a new rank on the board
 * never moves it; a task new to the day joins at the foot; only a drag
 * moves a row. The drag layer hands back the new order on the drop (and the
 * old one on a cancel). The order is kept on this device, per day, the rows
 * a project filter hides keeping their places. Spread `handlers` on the
 * list's `DragProvider`.
 */
export function useTodoOrder(day: string, today: string, ids: readonly string[]) {
  const [pinned, setPinned] = useState<Pinned>(() => ({
    day,
    ids: storedTodoOrder(day),
    unsaved: false,
  }));
  const current = pinned.day === day ? pinned.ids : storedTodoOrder(day);
  const order = inStoredOrder(ids, current);
  const known = new Set(current);
  // A task new to the day is pinned where it was drawn, at the foot, before it can move.
  if (order.some((id) => !known.has(id))) {
    setPinned({ day, ids: pinnedOrder(current, order), unsaved: true });
  }
  // Writes the pinned order to this device's storage once it is settled.
  useEffect(() => {
    if (pinned.unsaved) rememberTodoOrder(pinned.day, pinned.ids, today);
  }, [pinned, today]);
  const handlers = useSortableGroups({ [TODO_GROUP]: order }, (next, { settled }) => {
    const moved = next[TODO_GROUP] ?? order;
    setPinned({ day, ids: pinnedOrder(current, moved), unsaved: settled });
  });
  return { order, handlers };
}
