import { describe, expect, it } from 'vitest';
import { TaskEntity } from '../task.entity';
import { taskChangesOf, taskValues } from '../task-draft';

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

  // What breaks this: a time typed here sent with the old day, undoing a move made meanwhile.
  it.each(['11:00', null])(
    'sends a time changed to %s alone, so a day moved meanwhile stays',
    (dueTime) => {
      const opened = task({ dueTime: '09:30' });
      expect(taskChangesOf(opened, { ...taskValues(opened), dueTime })).toEqual({ dueTime });
    },
  );

  it('sends the day picked here with its time', () => {
    const opened = task({ dueDate: null });
    const picked = { dueDate: '2026-12-26', dueTime: '09:30' };
    expect(taskChangesOf(opened, { ...taskValues(opened), ...picked })).toEqual(picked);
  });

  it('sends the project and the milestone the move dropped', () => {
    expect(
      taskChangesOf(task(), { ...taskValues(task()), projectId: 'p-2', milestoneId: null }),
    ).toEqual({ projectId: 'p-2', milestoneId: null });
  });
});
