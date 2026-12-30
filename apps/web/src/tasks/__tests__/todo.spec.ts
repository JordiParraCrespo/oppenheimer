import {
  type SessionEntity,
  type TaskEntity,
  taskSessionsOf,
  todoPlaceOf,
} from '@oppenheimer/frontend-consumer';
import { sessionEntity, taskEntity } from '@oppenheimer/frontend-consumer/testing';
import { describe, expect, it } from 'vitest';
import { atLeast, picksInView, todoLabels, todoSearchSchema } from '../lib/todo';
import { todoStatusOf } from '../screens/todo/todo-list/lib/todo-status';

const DAY = '2026-11-08';

/** A task by id; `sessionIds` links it to those sessions. */
function task(
  id: string,
  { sessionIds = [], ...fields }: Partial<TaskEntity> & { sessionIds?: string[] } = {},
) {
  const at = new Date('2026-11-01T00:00:00Z');
  return taskEntity({
    id,
    projectId: 'p-1',
    status: 'todo',
    rank: id,
    title: `Task ${id}`,
    createdAt: at,
    updatedAt: at,
    ...fields,
    sessions: sessionIds.map((sessionId) => ({ sessionId, origin: 'started', linkedAt: at })),
  });
}

describe("To do's address and rows", () => {
  it('drops a day that is not on the calendar from the address', () => {
    expect(todoSearchSchema.parse({ date: '2026-99-99' }).date).toBeUndefined();
  });

  it('says since when a task was carried, then when it is due', () => {
    const due = { task: task('b', { dueDate: DAY }), reason: 'day' as const };
    expect(todoLabels(due, DAY, DAY)).toEqual([{ key: 'tasks.todo.state.todo' }]);
    expect(todoLabels(due, DAY, '2026-11-07')).toEqual([{ key: 'tasks.todo.state.due' }]);
    const old = task('old', { dueDate: '2026-11-02' });
    expect(todoLabels({ task: old, reason: 'overdue' }, DAY, DAY)).toEqual([
      { key: 'tasks.todo.state.overdue', date: '2026-11-02' },
    ]);
    const carried = {
      task: task('x', { focusDate: '2026-11-05', dueDate: '2026-11-12' }),
      reason: 'carried' as const,
    };
    expect(todoLabels(carried, DAY, DAY)).toEqual([
      { key: 'tasks.todo.state.since', date: '2026-11-05' },
      { key: 'tasks.todo.state.dueOn', date: '2026-11-12' },
    ]);
    // On a past day, a task due that day reads as due, not as overdue since that day.
    expect(todoLabels({ task: old, reason: 'day' }, '2026-11-02', DAY)).toEqual([
      { key: 'tasks.todo.state.due' },
    ]);
    // Planned for the day with no due date: nothing more to say.
    expect(todoLabels({ task: task('y', { focusDate: DAY }), reason: 'day' }, DAY, DAY)).toEqual(
      [],
    );
  });

  it('adds only the picks the filtered list still shows', () => {
    expect(picksInView(['a', 'd', 'x'], [task('d'), task('a')])).toEqual(['a', 'd']);
  });
});

const SESSIONS: ReadonlyMap<string, SessionEntity> = new Map([
  ['running', sessionEntity({ id: 'running', state: 'working' })],
  ['waiting', sessionEntity({ id: 'waiting', state: 'waiting-on-you' })],
]);

describe("a TODO row's status", () => {
  const statusOf = (row: TaskEntity) => {
    const status = todoStatusOf(row, todoPlaceOf(row, taskSessionsOf(row, SESSIONS)));
    return status.kind === 'session'
      ? [status.kind, status.session.session.id, status.label]
      : [status.kind, status.state, status.label];
  };

  it('names the session at work or a mark stands for, which the chip opens', () => {
    expect(statusOf(task('t', { status: 'doing', sessionIds: ['running'] }))).toEqual([
      'session',
      'running',
      'tasks.sessionState.running',
    ]);
    expect(statusOf(task('t', { status: 'doing', sessionIds: ['waiting'] }))).toEqual([
      'session',
      'waiting',
      'tasks.todo.mark.waiting',
    ]);
  });

  it('draws a dot for In review, which no session stands for, and the column otherwise', () => {
    expect(statusOf(task('t', { status: 'review' }))).toEqual([
      'dot',
      'pending',
      'tasks.todo.mark.review',
    ]);
    expect(statusOf(task('t'))).toEqual(['dot', 'idle', 'tasks.columns.todo']);
  });
});

// To do's counts come from a read of the day that can stop short (a page
// failed, or it reached its bound): what breaks this is a count drawn as if
// it were all of them.
describe('a count from a read that stopped short', () => {
  it('reads as at least that many', () => {
    expect(atLeast(12, true)).toBe('12+');
    expect(atLeast(12, false)).toBe('12');
  });
});
