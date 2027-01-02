import { emptyScope } from '@oppenheimer/backend-authz';
import { FakeClock, Time } from '@oppenheimer/backend-core';
import { None, Some } from 'oxide.ts';
import { describe, expect, it } from 'vitest';
import { testId } from '../../__tests__/ids.spec-support';
import { LinkTaskSessionCommand } from '../commands/link-task-session/link-task-session.command';
import { LinkTaskSessionCommandHandler } from '../commands/link-task-session/link-task-session.command-handler';
import { TriageTaskCommand } from '../commands/triage-task/triage-task.command';
import { TriageTaskCommandHandler } from '../commands/triage-task/triage-task.command-handler';
import { userActor } from '../domain/plan-change.types';
import { TaskEntity } from '../domain/task.entity';
import { taskRepositoryFake } from './tasks-ports.spec-support';

/**
 * Taking up a task an agent made: by a word, or by linking a session to it. What breaks
 * this: a task that stays in its person's Inbox after they took it up, or a second
 * triage moving the time of the first. Synthetic data.
 */
const scope = emptyScope(testId('user-1'), testId('org-1'));
const actor = userActor(testId('user-1'));
const NOW = Time.fromDate(new Date('2026-12-07T09:00:00Z'));

function setup(attached: 'attached' | 'session-not-found' = 'attached', found = true) {
  const task = TaskEntity.createNew({
    now: new Date('2026-12-01T09:00:00Z'),
    organizationId: testId('org-1'),
    projectId: testId('project-1'),
    milestoneId: null,
    status: 'todo',
    title: 'Biometric unlock',
    createdByUserId: testId('user-1'),
    actor,
    origin: 'agent',
  });
  const tasks = taskRepositoryFake({
    findOneById: async () => (found ? Some(task) : None),
    saveTriage: async () => undefined,
    attach: async () => attached,
  });
  const clock = new FakeClock(NOW);
  return {
    task,
    tasks,
    clock,
    triage: () =>
      new TriageTaskCommandHandler(tasks, clock).execute(
        new TriageTaskCommand({ scope, actor, origin: 'person', taskId: task.id }),
      ),
    link: () =>
      new LinkTaskSessionCommandHandler(tasks, clock).execute(
        new LinkTaskSessionCommand({
          scope,
          actor,
          origin: 'person',
          taskId: task.id,
          sessionId: testId('session-1'),
          userId: testId('user-1'),
          seenStatus: 'todo',
        }),
      ),
  };
}

describe('taking up a task', () => {
  it('is dated when the person did it, and a second time changes nothing', async () => {
    const { task, tasks, triage } = setup();
    await expect(triage()).resolves.toBe(task.id);
    expect(task.triagedAt).toEqual(NOW.toDate());
    await triage();
    expect(tasks.saveTriage).toHaveBeenCalledTimes(1);
  });

  it('comes with linking a session, dated the same as the link', async () => {
    const { task, tasks, link } = setup();
    await expect(link()).resolves.toBe(task.id);
    expect(task.triagedAt).toEqual(NOW.toDate());
    expect(tasks.attach).toHaveBeenCalledWith(
      task,
      {
        sessionId: 'session-1',
        origin: 'linked',
        linkedByUserId: 'user-1',
        linkedAt: NOW.toDate(),
      },
      'todo',
    );
  });

  it('refuses a session that is not there, and a task the caller cannot find', async () => {
    const noSession = setup('session-not-found');
    await expect(noSession.link()).rejects.toMatchObject({ code: 'TASKS_005' });
    expect(noSession.tasks.saveTriage).not.toHaveBeenCalled();

    const noTask = setup('attached', false);
    await expect(noTask.link()).rejects.toMatchObject({ code: 'TASKS_001' });
    await expect(noTask.triage()).rejects.toMatchObject({ code: 'TASKS_001' });
    expect(noTask.tasks.attach).not.toHaveBeenCalled();
    expect(noTask.tasks.saveTriage).not.toHaveBeenCalled();
  });
});
