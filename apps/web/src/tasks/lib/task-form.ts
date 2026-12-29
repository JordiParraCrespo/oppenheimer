import { addDays, type LiveEdit, weekdayOf } from '@oppenheimer/frontend-web';
import type { createTaskSchema } from '@oppenheimer/shared/schemas/task';
import type { input } from 'zod';

/** What the task form holds: the create schema's input. */
export type TaskFormInput = input<typeof createTaskSchema>;

/**
 * The fields that stay as shown when the task changes elsewhere, because what
 * was edited here needs them: a time its day, a day taken off no time, a
 * milestone its project, and a move to a project no milestone of the old one.
 */
export function taskHolds({ shown, saved, edited }: LiveEdit<TaskFormInput>) {
  const held: ('dueDate' | 'dueTime' | 'projectId' | 'milestoneId')[] = [];
  if (edited('dueTime') && shown.dueTime && !saved.dueDate) held.push('dueDate');
  if (edited('dueDate') && !shown.dueDate) held.push('dueTime');
  if (edited('milestoneId') && shown.milestoneId) held.push('projectId');
  if (edited('projectId') && shown.projectId !== saved.projectId) held.push('milestoneId');
  return held;
}

/** The due date's one-click days: today, tomorrow, next Monday. */
export function dueQuickDays(today: string) {
  return {
    today,
    tomorrow: addDays(today, 1),
    nextMonday: addDays(today, 7 - weekdayOf(today)),
  };
}

/** A milestone's target's one-click days: the end of this month, three months on. */
export function targetQuickDays(today: string) {
  const [year, month] = today.split('-').map(Number);
  const endOfMonth = new Date(Date.UTC(year, month, 0)).toISOString().slice(0, 10);
  return { endOfMonth, inThreeMonths: addDays(today, 90) };
}
