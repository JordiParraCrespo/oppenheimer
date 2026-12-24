import type { TaskEntity, TaskInput } from '@oppenheimer/frontend-consumer';
import { addDays, changedFields, weekdayOf } from '@oppenheimer/frontend-web';
import type { CreateTaskDto, createTaskSchema, TaskStatus } from '@oppenheimer/shared/schemas/task';
import type { input } from 'zod';

/** What the task form holds: the create schema's input. */
export type TaskFormInput = input<typeof createTaskSchema>;
/** What it hands back once the schema has parsed it. */
export type TaskFormOutput = CreateTaskDto;

/** The task dialog's starting values: the create schema's, with every field present. */
export type TaskFormValues = Omit<CreateTaskDto, 'status' | 'projectId' | 'notes'> & {
  status: TaskStatus;
  projectId: string;
  notes: string;
};

/** A new task's values: filed where the board is filtered, in the column it was asked from. */
export function newTaskValues(
  projectId: string,
  milestoneId: string | null,
  status: TaskStatus = 'todo',
): TaskFormValues {
  return {
    title: '',
    notes: '',
    status,
    projectId,
    milestoneId,
    dueDate: null,
    dueTime: null,
    focusDate: null,
    priority: null,
  };
}

export function taskValues(task: TaskEntity): TaskFormValues {
  return {
    title: task.title,
    notes: task.notes,
    status: task.status,
    projectId: task.projectId,
    milestoneId: task.milestoneId,
    dueDate: task.dueDate,
    dueTime: task.dueTime,
    focusDate: task.focusDate,
    priority: task.priority,
  };
}

/** What the form saves: every field, the notes without the space around them. */
export function taskInputOf(values: TaskFormOutput): TaskInput {
  return { ...values, notes: values.notes?.trim() ?? '' };
}

/**
 * What Save sends for a task that exists: only the fields that differ from
 * `opened`, the task as the dialog opened it. A time is of a day, and the API
 * refuses one without the other, so a new time brings its day.
 */
export function taskChangesOf(opened: TaskEntity, values: TaskFormOutput): Partial<TaskInput> {
  const next = taskInputOf(values);
  const changes = changedFields(taskInputOf(taskValues(opened)), next);
  return changes.dueTime ? { ...changes, dueDate: next.dueDate } : changes;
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
