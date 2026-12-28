import { TaskEntity } from '@oppenheimer/frontend-consumer';
import { describe, expect, it } from 'vitest';
import { type TaskFormInput, taskChangesOf, taskHolds, taskValues } from '../lib/task-form';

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

/**
 * An edit here that meets one made elsewhere. Regression: a due day changed
 * here kept the old empty time, and Save erased the time someone had added.
 */
describe('taskHolds', () => {
  const holds = (
    shown: Partial<TaskEntity>,
    saved: Partial<TaskEntity>,
    ...edited: (keyof TaskFormInput)[]
  ) =>
    taskHolds({
      shown: taskValues(task(shown)),
      saved: taskValues(task(saved)),
      edited: (name) => edited.includes(name),
    });

  it('lets a time added elsewhere follow a day changed here', () => {
    expect(holds({ dueDate: '2026-12-25' }, { dueTime: '10:00' }, 'dueDate')).toEqual([]);
  });

  it('keeps the day of a time typed here, and no time for a day taken off here', () => {
    expect(holds({ dueTime: '11:00' }, { dueDate: null }, 'dueTime')).toEqual(['dueDate']);
    expect(holds({ dueDate: null }, { dueTime: '10:00' }, 'dueDate')).toEqual(['dueTime']);
  });

  it('lets a project move elsewhere stand when the milestone was cleared here, not picked', () => {
    const moved = { projectId: 'p-2', milestoneId: null };
    expect(holds({ milestoneId: null }, moved, 'milestoneId')).toEqual([]);
    expect(holds({ milestoneId: 'm-2' }, moved, 'milestoneId')).toEqual(['projectId']);
  });

  it('keeps a project picked here clear of a milestone set in the old one', () => {
    expect(holds({ projectId: 'p-2', milestoneId: null }, {}, 'projectId')).toEqual([
      'milestoneId',
    ]);
  });
});
