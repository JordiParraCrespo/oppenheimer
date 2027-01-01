import { describe, expect, it } from 'vitest';
import {
  createMilestoneSchema,
  createTaskSchema,
  MILESTONE_NAME_MAX,
  TASK_BLOCKED_REASON_MAX,
  TASK_NOTES_MAX,
  TASK_TITLE_MAX,
  updateMilestoneSchema,
  updateTaskSchema,
} from '../task.schema.js';
import { heldAt, letters, limitsHeldBy, refusedAt, uuidAt } from './refused-at.spec-support.js';

const day = '2027-03-01';
const nextDay = '2027-03-02';

describe('a task’s due time', () => {
  it('needs a day when the task is made', () => {
    const task = { title: 'Ship' };
    expect(refusedAt(createTaskSchema, { ...task, dueDate: day, dueTime: '09:00' })).toEqual([]);
    expect(refusedAt(createTaskSchema, { ...task, dueTime: '09:00' })).toEqual(['dueTime']);
  });

  // What breaks this: refusing a time sent alone, which is of the day the task already has.
  it('may be sent alone in a change, but not with the day taken away', () => {
    expect(refusedAt(updateTaskSchema, { dueTime: '09:00' })).toEqual([]);
    expect(refusedAt(updateTaskSchema, { dueDate: day, dueTime: '09:00' })).toEqual([]);
    expect(refusedAt(updateTaskSchema, { dueDate: null, dueTime: null })).toEqual([]);
    expect(refusedAt(updateTaskSchema, { dueDate: null, dueTime: '09:00' })).toEqual(['dueTime']);
  });
});

describe.each([
  [
    'a new milestone',
    createMilestoneSchema,
    { name: 'Beta', projectId: '5b0f7a56-0b9e-4a52-9d0c-1f6f5a2f3c11' },
  ],
  ['a change to a milestone', updateMilestoneSchema, {}],
])('%s', (_, schema, milestone) => {
  it('ends on the day it starts or later', () => {
    expect(refusedAt(schema, { ...milestone, startDate: day, targetDate: day })).toEqual([]);
    expect(refusedAt(schema, { ...milestone, startDate: day, targetDate: nextDay })).toEqual([]);
    expect(refusedAt(schema, { ...milestone, startDate: nextDay, targetDate: day })).toEqual([
      'targetDate',
    ]);
  });

  it('may have either day alone', () => {
    expect(refusedAt(schema, { ...milestone, startDate: day, targetDate: null })).toEqual([]);
    expect(refusedAt(schema, { ...milestone, targetDate: day })).toEqual([]);
  });
});

describe('the plan’s limits', () => {
  it('hold a task to its title, its notes and why it is blocked', () => {
    const task = (over: number) => ({
      title: letters(TASK_TITLE_MAX + over),
      notes: letters(TASK_NOTES_MAX + over),
      blockedReason: letters(TASK_BLOCKED_REASON_MAX + over),
    });
    expect(limitsHeldBy(createTaskSchema, task)).toEqual(heldAt('title', 'notes'));
    expect(limitsHeldBy(updateTaskSchema, task)).toEqual(heldAt('title', 'notes', 'blockedReason'));
  });

  it.each([
    ['made', createMilestoneSchema],
    ['changed', updateMilestoneSchema],
  ])('hold a milestone that is %s to its name', (_, schema) => {
    expect(
      limitsHeldBy(schema, (over) => ({
        name: letters(MILESTONE_NAME_MAX + over),
        projectId: uuidAt(1),
      })),
    ).toEqual(heldAt('name'));
  });
});
