import { changedFields } from '@oppenheimer/frontend-core/kernel';
import type { CreateTaskDto, TaskStatus } from '@oppenheimer/shared/schemas/task';
import type { TaskEntity, TaskInput } from './task.entity';

/** What the task form hands back once the schema has parsed it. */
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
export function taskInputOf(values: TaskFormOutput | TaskFormValues): TaskInput {
  return { ...values, notes: values.notes?.trim() ?? '' };
}

/**
 * What Save sends for a task that exists: only the fields that differ from
 * `saved`, which the untouched ones follow. A new time goes without its day
 * unless that changed here too, so a day moved meanwhile stays.
 */
export function taskChangesOf(
  saved: TaskEntity,
  values: TaskFormOutput | TaskFormValues,
): Partial<TaskInput> {
  return changedFields(taskInputOf(taskValues(saved)), taskInputOf(values));
}
