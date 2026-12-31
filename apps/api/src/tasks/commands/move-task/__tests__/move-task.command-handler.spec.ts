import { randomUUID } from 'node:crypto';
import type { AccessScope } from '@oppenheimer/backend-authz';
import { newId } from '@oppenheimer/backend-ddd';
import { moveTaskSchema } from '@oppenheimer/shared';
import { Some } from 'oxide.ts';
import { describe, expect, it, vi } from 'vitest';
import { taskRepositoryFake } from '../../../__tests__/tasks-ports.spec-support';
import type { TaskPlacement, TaskRepositoryPort } from '../../../database/task.repository.port';
import { userActor } from '../../../domain/plan-change.types';
import { TaskEntity } from '../../../domain/task.entity';
import { MoveTaskCommand } from '../move-task.command';
import { MoveTaskCommandHandler } from '../move-task.command-handler';

/**
 * Where a move asks the repository to place the task: first, after a task of
 * the column, or at the end of the column, which is what Move to sends now
 * that the board reads a column a page at a time and cannot name its last
 * card. The ranks themselves are the integration suite's.
 */

const scope = {} as AccessScope;

function setup() {
  const task = TaskEntity.createNew({
    now: new Date(),
    organizationId: newId(),
    projectId: newId(),
    milestoneId: null,
    status: 'todo',
    title: 'Biometric unlock',
    createdByUserId: newId(),
    actor: userActor(newId()),
    origin: 'person',
  });
  const tasks: Pick<TaskRepositoryPort, 'findOneById' | 'move'> = {
    findOneById: vi.fn().mockResolvedValue(Some(task)),
    move: vi.fn().mockResolvedValue('placed'),
  };
  const handler = new MoveTaskCommandHandler(taskRepositoryFake(tasks));
  const placed = async (body: unknown) => {
    await handler.execute(
      new MoveTaskCommand({
        scope,
        actor: userActor(newId()),
        taskId: task.id,
        move: moveTaskSchema.parse(body),
      }),
    );
    return vi.mocked(tasks.move).mock.calls[0]?.[1] as TaskPlacement;
  };
  return { placed };
}

describe('MoveTaskCommandHandler', () => {
  it('places a move with position "end" after the column’s last task, however much of it the client read', async () => {
    expect(await setup().placed({ status: 'done', position: 'end' })).toEqual({
      status: 'done',
      after: { kind: 'last' },
    });
  });

  it('places first for a null afterTaskId and after the task named otherwise', async () => {
    expect((await setup().placed({ status: 'doing', afterTaskId: null })).after).toEqual({
      kind: 'first',
    });
    const above = randomUUID();
    expect((await setup().placed({ status: 'doing', afterTaskId: above })).after).toEqual({
      kind: 'task',
      taskId: above,
    });
  });

  it('refuses a move that names both the end and a task, or no place at all', () => {
    expect(
      moveTaskSchema.safeParse({ status: 'done', position: 'end', afterTaskId: null }).success,
    ).toBe(false);
    expect(
      moveTaskSchema.safeParse({ status: 'done', position: 'end', afterTaskId: randomUUID() })
        .success,
    ).toBe(false);
    expect(moveTaskSchema.safeParse({ status: 'done' }).success).toBe(false);
  });
});
