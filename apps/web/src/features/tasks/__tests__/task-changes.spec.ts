import { TaskEntity } from '@oppenheimer/frontend-consumer';
import { describe, expect, it } from 'vitest';
import { taskChangesOf, taskValues } from '../lib/task-form';

/** What Save sends for a task that exists, against the task as the dialog opened it. */
const task = (fields: Partial<TaskEntity> = {}) =>
  Object.assign(Object.create(TaskEntity.prototype) as TaskEntity, {
    title: 'Ship it',
    notes: 'Steps\n',
    status: 'todo',
    projectId: 'p-1',
    milestoneId: 'm-1',
    dueDate: '2026-12-24',
    dueTime: null,
    focusDate: null,
    priority: null,
    ...fields,
  });

describe('taskChangesOf', () => {
  it('sends nothing for a task left as it was, stray space in its notes included', () => {
    expect(taskChangesOf(task(), taskValues(task()))).toEqual({});
  });

  it('sends a new time with its day, which the API refuses it without', () => {
    expect(taskChangesOf(task(), { ...taskValues(task()), dueTime: '09:30' })).toEqual({
      dueDate: '2026-12-24',
      dueTime: '09:30',
    });
  });

  it('sends a cleared time alone, so a day moved meanwhile stays', () => {
    const opened = task({ dueTime: '09:30' });
    expect(taskChangesOf(opened, { ...taskValues(opened), dueTime: null })).toEqual({
      dueTime: null,
    });
  });

  it('sends the project and the milestone the move dropped', () => {
    expect(
      taskChangesOf(task(), { ...taskValues(task()), projectId: 'p-2', milestoneId: null }),
    ).toEqual({ projectId: 'p-2', milestoneId: null });
  });
});
