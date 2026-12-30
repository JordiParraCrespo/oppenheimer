import { type TaskEntity, taskValues } from '@oppenheimer/frontend-consumer';
import { taskEntity } from '@oppenheimer/frontend-consumer/testing';
import { describe, expect, it } from 'vitest';
import { type TaskFormInput, taskHolds } from '../lib/task-form';

const AT = new Date('2026-12-01T09:00:00Z');
const task = (fields: Partial<TaskEntity>) =>
  taskEntity({
    id: 't-1',
    title: 'Ship it',
    status: 'todo',
    rank: 'a',
    projectId: 'p-1',
    milestoneId: 'm-1',
    dueDate: '2026-12-24',
    createdAt: AT,
    updatedAt: AT,
    ...fields,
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
