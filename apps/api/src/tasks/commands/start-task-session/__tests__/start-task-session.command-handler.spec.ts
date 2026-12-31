import { randomUUID } from 'node:crypto';
import { emptyScope } from '@oppenheimer/backend-authz';
import { FakeClock, Time } from '@oppenheimer/backend-core';
import { newId } from '@oppenheimer/backend-ddd';
import { FIELD_BOUNDS, type OrganizationId, type UserId } from '@oppenheimer/shared';
import { Option } from 'oxide.ts';
import { describe, expect, it, vi } from 'vitest';
import { commandBusFake } from '../../../../__tests__/nest-fakes.spec-support';
import { CreateSessionCommand } from '../../../../sessions/commands/create-session/create-session.command';
import { StartCloudSessionCommand } from '../../../../sessions/commands/start-cloud-session/start-cloud-session.command';
import { taskRepositoryFake } from '../../../__tests__/tasks-ports.spec-support';
import { userActor } from '../../../domain/plan-change.types';
import { TaskEntity } from '../../../domain/task.entity';
import { StartTaskSessionCommand } from '../start-task-session.command';
import { StartTaskSessionCommandHandler } from '../start-task-session.command-handler';

/**
 * A session started from a task is named after the task's title, so the
 * sidebar and the task's card say the same thing. What breaks this: a start
 * that leaves the name to the namer (a model's guess from the prompt), one
 * that overrides a name the caller sent, or a title past a session name's
 * bound refused instead of cut.
 */
const userId = newId<UserId>();
const organizationId = newId<OrganizationId>();
const scope = emptyScope(userId, organizationId);

const NOW = new Date('2026-12-07T09:00:00Z');

function setup(title: string, origin: 'person' | 'agent' = 'person') {
  const task = TaskEntity.createNew({
    now: new Date(),
    organizationId,
    projectId: newId(),
    milestoneId: null,
    status: 'todo',
    title,
    createdByUserId: userId,
    actor: userActor(userId),
    origin,
  });
  const tasks = taskRepositoryFake({
    findOneById: vi.fn(async () => Option(task)),
    attach: async () => 'attached',
  });
  const execute = vi.fn(async (_command: CreateSessionCommand | StartCloudSessionCommand) => ({
    sessionId: randomUUID(),
    hints: [],
  }));
  const handler = new StartTaskSessionCommandHandler(
    tasks,
    commandBusFake(execute),
    new FakeClock(Time.fromDate(NOW)),
  );
  const start = (input: StartTaskSessionCommand['input']) =>
    handler.execute(
      new StartTaskSessionCommand({
        scope,
        actor: userActor(userId),
        origin: 'person',
        userId,
        taskId: task.id,
        input,
        idempotencyKey: null,
      }),
    );
  const sent = () => execute.mock.calls[0][0];
  return { start, sent, task, tasks };
}

const session = (name?: string): StartTaskSessionCommand['input'] => ({
  session: {
    hostId: newId(),
    agent: 'claude-code',
    checkouts: [],
    prompt: 'Biometric unlock\n\nFace ID on the lock screen',
    ...(name ? { name } : {}),
  },
  seenStatus: 'todo',
});

describe('StartTaskSessionCommandHandler: the task it starts', () => {
  // What breaks this: a task an agent made left in its person's Inbox after they started it.
  it('is taken up by the start, and dated the same as its link', async () => {
    const { start, task, tasks } = setup('Rotate the staging keys', 'agent');
    await start(session());
    expect(task.triagedAt).toEqual(NOW);
    expect(tasks.attach).toHaveBeenCalledWith(
      task,
      expect.objectContaining({ linkedByUserId: userId, linkedAt: NOW }),
      'todo',
    );
  });
});

describe('StartTaskSessionCommandHandler: the session is named after the task', () => {
  it('names a host session after the task title', async () => {
    const { start, sent } = setup('Biometric unlock');
    await start(session());
    expect(sent()).toBeInstanceOf(CreateSessionCommand);
    expect(sent().input.name).toBe('Biometric unlock');
  });

  it('names a vendor cloud session after the task title', async () => {
    const { start, sent } = setup('Biometric unlock');
    await start({
      cloud: {
        provider: 'cursor',
        checkout: { installationId: randomUUID(), githubRepoId: 1, baseBranch: 'main' },
        prompt: 'Biometric unlock',
      },
      seenStatus: 'todo',
    });
    expect(sent()).toBeInstanceOf(StartCloudSessionCommand);
    expect(sent().input.name).toBe('Biometric unlock');
  });

  it('keeps a name the caller sent', async () => {
    const { start, sent } = setup('Biometric unlock');
    await start(session('Face ID spike'));
    expect(sent().input.name).toBe('Face ID spike');
  });

  it("cuts a title to a session name's bound in UTF-16 units, never inside an emoji", async () => {
    const max = FIELD_BOUNDS.displayName.max;
    const { start, sent } = setup(`${'a'.repeat(max - 1)}😀😀`);
    await start(session());
    expect(sent().input.name).toBe('a'.repeat(max - 1));
  });

  it('cuts a title of emoji to whole emoji within the bound', async () => {
    const max = FIELD_BOUNDS.displayName.max;
    const { start, sent } = setup('😀'.repeat(max));
    await start(session());
    expect(sent().input.name).toBe('😀'.repeat(max / 2));
  });
});
