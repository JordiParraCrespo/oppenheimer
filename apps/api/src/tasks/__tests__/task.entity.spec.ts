import { randomUUID } from 'node:crypto';
import { newId } from '@oppenheimer/backend-ddd';
import type { SessionId, UserId } from '@oppenheimer/shared';
import { describe, expect, it } from 'vitest';
import { testId } from '../../__tests__/ids.spec-support';
import { TaskActivityLoggedDomainEvent } from '../domain/events/task-activity-logged.domain-event';
import { userActor } from '../domain/plan-change.types';
import { TaskEntity } from '../domain/task.entity';
import { rankBetween } from '../domain/task-rank.policy';

const newTask = (status: TaskEntity['status'] = 'todo') =>
  TaskEntity.createNew({
    now: new Date(),
    organizationId: newId(),
    projectId: newId(),
    milestoneId: null,
    status,
    title: 'Biometric unlock',
    createdByUserId: newId(),
    actor: userActor(newId()),
    origin: 'person',
  });

describe('TaskEntity: what a write logs', () => {
  it('logs a placement retried after a lost rank race once, from where it started', () => {
    const task = newTask();
    task.clearChanges();
    // The repository places, loses on the unique rank, rolls back and places again.
    task.place('done', rankBetween('', null), new Date());
    task.place('done', rankBetween(rankBetween('', null), null), new Date());
    expect(task.changesToLog.map((change) => [change.kind, change.payload])).toEqual([
      ['completed', { from: 'todo' }],
    ]);
  });

  it('refuses a change that names no one', () => {
    const task = TaskEntity.create({
      id: newId(),
      props: { ...newTask().getProps() },
    });
    expect(() => task.block('waiting', new Date())).toThrow(
      expect.objectContaining({
        code: 'GENERIC.ARGUMENT_NOT_PROVIDED',
        message: expect.stringMatching(/names who made it/),
      }),
    );
  });

  it('does not block a Done task, and unblocks a task moved to Done', () => {
    const done = newTask('done');
    done.block('waiting', new Date());
    expect(done.blockedReason).toBeNull();

    const task = newTask();
    task.block('waiting on keys', new Date());
    task.place('done', rankBetween('', null), new Date());
    expect(task.blockedReason).toBeNull();
    expect(task.blockedAt).toBeNull();
  });
});

describe('TaskEntity: a task an agent made', () => {
  const fromAgent = () =>
    TaskEntity.createNew({
      now: new Date(),
      organizationId: newId(),
      projectId: newId(),
      milestoneId: null,
      status: 'todo',
      title: 'Rotate the staging keys',
      createdByUserId: newId(),
      actor: { type: 'agent', userId: newId(), agentId: randomUUID() },
      origin: 'agent',
    });

  it('waits for its person, while a task the person made is taken up when it is made', () => {
    expect(fromAgent().triagedAt).toBeNull();
    expect(newTask().triagedAt).toBeInstanceOf(Date);
  });

  it('is taken up only by its person, once', () => {
    const task = fromAgent();
    task.triage('agent', new Date());
    expect(task.triagedAt).toBeNull();
    const at = new Date('2026-11-12T09:00:00Z');
    task.triage('person', at);
    task.triage('person', new Date('2026-11-13T09:00:00Z'));
    expect(task.triagedAt).toEqual(at);
  });
});

describe('TaskEntity: what a follower of its project is told', () => {
  // Regression: a bot following a project woke for a move with the wrong
  // columns, or twice for a placement retried after a lost rank race.
  it('raises one event per logged change, naming the columns a move went between', () => {
    const task = newTask();
    task.clearChanges();
    task.place('review', rankBetween('', null), new Date());
    task.place('review', rankBetween(rankBetween('', null), null), new Date());
    task.block('waiting on design', new Date());
    const events = task.activityEvents();
    expect(events.every((event) => event instanceof TaskActivityLoggedDomainEvent)).toBe(true);
    expect(events.map(({ kind, from, to }) => ({ kind, from, to }))).toEqual([
      { kind: 'status_changed', from: 'todo', to: 'review' },
      { kind: 'blocked', from: null, to: 'review' },
    ]);
    expect(events[0]).toMatchObject({
      aggregateId: task.id,
      projectId: task.projectId,
      title: 'Biometric unlock',
    });
  });

  it('tells completion, reopening and deletion by the column left and the one reached', () => {
    const task = newTask('doing');
    task.clearChanges();
    task.place('done', rankBetween('', null), new Date());
    expect(task.activityEvents().map(({ kind, from, to }) => [kind, from, to])).toEqual([
      ['completed', 'doing', 'done'],
    ]);
    task.clearChanges();
    task.remove(new Date());
    expect(task.activityEvents().map(({ kind, from, to }) => [kind, from, to])).toEqual([
      ['deleted', 'done', null],
    ]);
  });

  it('names where a reassigned task was, so followers of the place it left hear of it', () => {
    const task = newTask();
    const before = { projectId: task.projectId, milestoneId: null };
    task.clearChanges();
    task.file(newId(), null, new Date());
    const [event] = task.activityEvents();
    expect(event).toMatchObject({ kind: 'reassigned', previous: before });
    expect(event.projectId).not.toBe(before.projectId);
  });
});

describe('TaskEntity: taken off To do', () => {
  it('stays off until its person gives it a TODO day or its due date changes', () => {
    const task = newTask();
    task.edit({ focusDate: '2026-11-13', dueDate: '2026-11-15' }, new Date());
    task.edit({ focusDate: null, offTodo: true }, new Date());
    expect([task.offTodo, task.focusDate]).toEqual([true, null]);

    task.edit({ title: 'Biometric unlock, v2', priority: 'high' }, new Date());
    expect(task.offTodo).toBe(true);

    task.edit({ focusDate: '2026-11-18' }, new Date());
    expect(task.offTodo).toBe(false);

    task.edit({ focusDate: null, offTodo: true }, new Date());
    task.edit({ dueDate: '2026-11-15' }, new Date());
    task.edit({ dueDate: '2026-11-15', dueTime: '11:00' }, new Date());
    expect(task.offTodo).toBe(true);
    task.edit({ dueDate: '2026-11-20' }, new Date());
    expect(task.offTodo).toBe(false);
  });
});

describe('TaskEntity: what To do can be rebuilt from', () => {
  const focusLog = (task: TaskEntity) =>
    task.changesToLog.filter((change) => change.kind === 'focused').map((change) => change.payload);

  // Without these a past day's list cannot be rebuilt: the row keeps only the latest day.
  it('logs every move of its TODO day and of its place on To do, with what it was', () => {
    const task = newTask();
    task.clearChanges();
    task.edit({ focusDate: '2026-12-07' }, new Date());
    task.edit({ focusDate: '2026-12-08' }, new Date());
    task.edit({ focusDate: null, offTodo: true }, new Date());
    task.edit({ dueDate: '2026-12-10' }, new Date());
    expect(focusLog(task)).toEqual([
      { from: null, to: '2026-12-07', wasOffTodo: false, offTodo: false },
      { from: '2026-12-07', to: '2026-12-08', wasOffTodo: false, offTodo: false },
      { from: '2026-12-08', to: null, wasOffTodo: false, offTodo: true },
      // A new due date puts it back on To do: that is a move of its place too.
      { from: null, to: null, wasOffTodo: true, offTodo: false },
    ]);
  });

  it('logs nothing for an edit that leaves its day and its place as they were', () => {
    const task = newTask();
    task.edit({ focusDate: '2026-12-07' }, new Date());
    task.clearChanges();
    task.edit({ focusDate: '2026-12-07', title: 'Biometric unlock, v2' }, new Date());
    task.edit({ dueDate: '2026-12-09' }, new Date());
    expect(focusLog(task)).toEqual([]);
  });

  it('logs the day a task is made with, and tells no follower of it', () => {
    const task = TaskEntity.createNew({
      now: new Date(),
      organizationId: newId(),
      projectId: newId(),
      milestoneId: null,
      status: 'todo',
      title: 'Biometric unlock',
      focusDate: '2026-12-07',
      createdByUserId: newId(),
      actor: userActor(newId()),
      origin: 'person',
    });
    expect(focusLog(task)).toEqual([
      { from: null, to: '2026-12-07', wasOffTodo: false, offTodo: false },
    ]);
    expect(task.activityEvents().map((event) => event.kind)).toEqual(['created']);
  });
});

describe('TaskEntity: the session that works it', () => {
  it('logs a session linked to it at the time of the link, once', () => {
    const task = newTask();
    task.clearChanges();
    const linkedAt = new Date('2026-12-07T09:00:00Z');
    const link = {
      sessionId: testId<SessionId>('session-1'),
      origin: 'linked' as const,
      linkedByUserId: testId<UserId>('user-1'),
      linkedAt,
    };
    task.attach(link, linkedAt);
    task.attach(link, new Date('2026-12-07T10:00:00Z'));
    expect(task.sessions).toEqual([link]);
    expect(task.changesToLog).toEqual([
      expect.objectContaining({
        kind: 'session_linked',
        payload: { sessionId: 'session-1', origin: 'linked' },
        occurredAt: linkedAt,
      }),
    ]);
  });
});

describe('TaskEntity: each change is dated by the instant it is told', () => {
  const AT = new Date('2026-12-07T09:00:00Z');
  const logged = (change: (task: TaskEntity) => void, status: TaskEntity['status'] = 'todo') => {
    const task = newTask(status);
    task.clearChanges();
    change(task);
    return {
      task,
      log: task.changesToLog.map(({ kind, payload, occurredAt }) => ({
        kind,
        payload,
        occurredAt,
      })),
    };
  };
  const rank = rankBetween('', null);

  it('one made Done is completed then, and one made open is not', () => {
    const made = (status: TaskEntity['status']) =>
      TaskEntity.createNew({
        now: AT,
        organizationId: testId('org-1'),
        projectId: testId('project-1'),
        milestoneId: null,
        status,
        title: 'Biometric unlock',
        createdByUserId: testId('user-1'),
        actor: userActor(testId('user-1')),
        origin: 'person',
      });
    expect(made('done').completedAt).toEqual(AT);
    expect(made('done').changesToLog.map((change) => change.kind)).toEqual([
      'created',
      'completed',
    ]);
    expect(made('todo').completedAt).toBeNull();
    expect(made('todo').changesToLog.map((change) => change.kind)).toEqual(['created']);
  });

  it('a new due date, from the old day and time to the new', () => {
    const { task, log } = logged((it) => it.edit({ dueDate: '2026-12-09', dueTime: '10:30' }, AT));
    expect(task.updatedAt).toEqual(AT);
    expect(log).toContainEqual({
      kind: 'rescheduled',
      payload: {
        from: { dueDate: null, dueTime: null },
        to: { dueDate: '2026-12-09', dueTime: '10:30' },
      },
      occurredAt: AT,
    });
  });

  it('a move to another project and milestone', () => {
    const { task, log } = logged((it) => it.file(testId('project-2'), 'milestone-2', AT));
    expect(task.updatedAt).toEqual(AT);
    expect(log).toEqual([
      {
        kind: 'reassigned',
        payload: {
          from: { projectId: expect.any(String), milestoneId: null },
          to: { projectId: 'project-2', milestoneId: 'milestone-2' },
        },
        occurredAt: AT,
      },
    ]);
  });

  it('a block with its reason, and its end', () => {
    const { log } = logged((it) => {
      it.block(' waiting on keys ', AT);
      it.block(null, AT);
    });
    expect(log).toEqual([
      { kind: 'blocked', payload: { reason: 'waiting on keys' }, occurredAt: AT },
      { kind: 'unblocked', payload: {}, occurredAt: AT },
    ]);
  });

  it('a change of column, and a Done task reopened', () => {
    expect(logged((it) => it.place('doing', rank, AT)).log).toEqual([
      { kind: 'status_changed', payload: { from: 'todo', to: 'doing' }, occurredAt: AT },
    ]);
    const reopened = logged((it) => it.place('todo', rank, AT), 'done');
    expect(reopened.task.completedAt).toBeNull();
    expect(reopened.log).toEqual([{ kind: 'reopened', payload: { to: 'todo' }, occurredAt: AT }]);
  });
});

describe('TaskEntity: a session attached to it', () => {
  it.each([
    ['todo', 'todo', true],
    // Dragged after the click, either way: the drag wins.
    ['doing', 'todo', false],
    ['todo', 'doing', false],
    // Already under way, or over: attaching moves nothing.
    ['doing', 'doing', false],
    ['review', 'review', false],
    ['done', 'done', false],
  ] as const)('in %s, seen in %s, starts its work: %s', (status, seen, starts) => {
    expect(newTask(status).startsWorkOnAttach(seen)).toBe(starts);
  });
});
