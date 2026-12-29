import type { TaskEntity, TodoEntry } from '@oppenheimer/frontend-consumer';
import { searchText } from '@oppenheimer/frontend-web';
import type { TodoReason } from '@oppenheimer/shared/plan';
import { calendarDateSchema } from '@oppenheimer/shared/schemas/task';
import { z } from 'zod';

/**
 * To do's address: the projects it is
 * narrowed to (as on the board), the day it lists (`YYYY-MM-DD`, today when
 * absent) and `overdue=off` to leave out what is overdue, which it includes
 * by default. `task` opens that task's dialog and `start` Start session for
 * it, as on the board.
 */
export const todoSearchSchema = z.object({
  project: searchText,
  date: calendarDateSchema.optional().catch(undefined),
  overdue: z.literal('off').optional().catch(undefined),
  task: searchText,
  start: searchText,
});

export type { TodoReason };

/** One part of a row's second line, as a translation key and the day it names. */
export type TodoLabel =
  | {
      key: 'tasks.todo.state.overdue' | 'tasks.todo.state.since' | 'tasks.todo.state.dueOn';
      date: string;
    }
  | { key: 'tasks.todo.state.todo' | 'tasks.todo.state.due' };

/**
 * A row's second line, beside its milestone: since when it has been on To do
 * when it was carried over, then when it is due: overdue since its day, "due
 * today" on today ("due" on another day it is due), or the day it is due.
 * A task with no due date that is planned for the day says nothing more.
 * Where the task stands is the row's status dot, not this line.
 */
export function todoLabels(entry: TodoEntry, day: string, today: string): TodoLabel[] {
  const { task } = entry;
  const labels: TodoLabel[] = [];
  if (entry.reason === 'carried' && task.focusDate)
    labels.push({ key: 'tasks.todo.state.since', date: task.focusDate });
  // Due on the day shown is that day's own, even on a past day it is now overdue for.
  if (task.dueDate === day)
    labels.push({ key: day === today ? 'tasks.todo.state.todo' : 'tasks.todo.state.due' });
  else if (task.isOverdue(today) && task.dueDate)
    labels.push({ key: 'tasks.todo.state.overdue', date: task.dueDate });
  else if (task.dueDate) labels.push({ key: 'tasks.todo.state.dueOn', date: task.dueDate });
  return labels;
}

/** The picks Add puts on the day: those the filtered list still shows, so a hidden pick waits. */
export function picksInView(picked: readonly string[], shown: readonly TaskEntity[]): string[] {
  const ids = new Set(shown.map((task) => task.id));
  return picked.filter((id) => ids.has(id));
}

/** A count as drawn: "*n*+" when the read it came from stopped short, so it is at least `n`. */
export function atLeast(count: number, short: boolean): string {
  return short ? `${count}+` : String(count);
}
