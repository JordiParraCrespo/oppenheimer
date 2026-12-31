import {
  type PlanTaskEventKind,
  type ProjectId,
  TASK_STATUSES,
  type TaskStatus,
} from '@oppenheimer/shared';
import { oneOf } from '@oppenheimer/shared/json';
import type { PlanChange } from './plan-change.types';

/** The changes of a task that Stats counts by the week. */
export const COUNTED_TASK_EVENT_KINDS = [
  'created',
  'completed',
] as const satisfies readonly PlanTaskEventKind[];

/** The changes a follower hears of: all Plan logs but a TODO day, which is the person's own planning. */
export type TaskActivityKind = Exclude<PlanTaskEventKind, 'focused'>;

/** A change as a follower reads it: which columns it moved between, and where it was filed before. */
export interface TaskActivity {
  kind: TaskActivityKind;
  from: TaskStatus | null;
  to: TaskStatus | null;
  previous: { projectId: ProjectId; milestoneId: string | null } | null;
}

/**
 * What a logged change tells a follower of the task, from the change and the
 * column the task is in once the write lands.
 * A move names both columns; a completion the one it left; a reopening the
 * one it went to; a delete the one it was in. Any other change names the
 * column it stays in. Pure.
 */
export function taskActivityOf(change: PlanChange, status: TaskStatus): TaskActivity {
  const kind = change.kind as TaskActivityKind;
  const { payload } = change;
  const base = { kind, previous: null };
  switch (kind) {
    case 'status_changed':
      return { ...base, from: taskStatusOf(payload.from), to: taskStatusOf(payload.to) ?? status };
    case 'completed':
      return { ...base, from: taskStatusOf(payload.from), to: 'done' };
    case 'reopened':
      return { ...base, from: 'done', to: taskStatusOf(payload.to) ?? status };
    case 'deleted':
      return { ...base, from: status, to: null };
    case 'reassigned':
      return { kind, from: null, to: status, previous: placeOf(payload.from) };
    default:
      return { ...base, from: null, to: status };
  }
}

/** The column a logged change names; null for none, or one this build does not know. */
export function taskStatusOf(value: unknown): TaskStatus | null {
  return oneOf(TASK_STATUSES, value);
}

/** The log is ours: a project it names is the id the change wrote. */
function isProjectId(value: unknown): value is ProjectId {
  return typeof value === 'string';
}

function placeOf(value: unknown): TaskActivity['previous'] {
  if (typeof value !== 'object' || value === null) return null;
  const { projectId, milestoneId } = value as Record<string, unknown>;
  if (!isProjectId(projectId)) return null;
  return { projectId, milestoneId: typeof milestoneId === 'string' ? milestoneId : null };
}
