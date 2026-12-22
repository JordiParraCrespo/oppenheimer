import { randomUUID } from 'node:crypto';
import type { AccessScope } from '@oppenheimer/backend-authz';
import { FIELD_BOUNDS } from '@oppenheimer/shared';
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
const userId = randomUUID();
const scope = { organizationId: randomUUID(), userId } as unknown as AccessScope;

function setup(title: string) {
  const task = TaskEntity.createNew({
    organizationId: scope.organizationId as string,
    projectId: randomUUID(),
    milestoneId: null,
    status: 'todo',
    title,
    createdByUserId: userId,
    actor: userActor(userId),
    origin: 'person',
  });
  const tasks = taskRepositoryFake({
    findOneById: vi.fn(async () => Option(task)),
    attach: vi.fn(async () => undefined),
  });
  const execute = vi.fn(async () => ({ sessionId: randomUUID(), hints: [] }));
  const handler = new StartTaskSessionCommandHandler(tasks, commandBusFake(execute));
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
  const sent = () => execute.mock.calls[0]?.[0] as CreateSessionCommand | StartCloudSessionCommand;
  return { start, sent };
}

const session = (name?: string) => ({
  session: {
    hostId: randomUUID(),
    agent: 'claude-code' as const,
    checkouts: [],
    prompt: 'Biometric unlock\n\nFace ID on the lock screen',
    ...(name ? { name } : {}),
  },
  seenStatus: 'todo' as const,
});

describe('StartTaskSessionCommandHandler: the session is named after the task', () => {
  it('names a host session after the task title', async () => {
    const { start, sent } = setup('Biometric unlock');
    await start(session() as unknown as StartTaskSessionCommand['input']);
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
    } as unknown as StartTaskSessionCommand['input']);
    expect(sent()).toBeInstanceOf(StartCloudSessionCommand);
    expect(sent().input.name).toBe('Biometric unlock');
  });

  it('keeps a name the caller sent', async () => {
    const { start, sent } = setup('Biometric unlock');
    await start(session('Face ID spike') as unknown as StartTaskSessionCommand['input']);
    expect(sent().input.name).toBe('Face ID spike');
  });

  it("cuts a title to a session name's bound in UTF-16 units, never inside an emoji", async () => {
    const max = FIELD_BOUNDS.displayName.max;
    const { start, sent } = setup(`${'a'.repeat(max - 1)}😀😀`);
    await start(session() as unknown as StartTaskSessionCommand['input']);
    expect(sent().input.name).toBe('a'.repeat(max - 1));
  });

  it('cuts a title of emoji to whole emoji within the bound', async () => {
    const max = FIELD_BOUNDS.displayName.max;
    const { start, sent } = setup('😀'.repeat(max));
    await start(session() as unknown as StartTaskSessionCommand['input']);
    expect(sent().input.name).toBe('😀'.repeat(max / 2));
  });
});
