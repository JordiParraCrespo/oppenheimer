import { emptyScope } from '@oppenheimer/backend-authz';
import { None, Some } from 'oxide.ts';
import { testId } from '../../__tests__/ids.spec-support';
import { DeleteMilestoneCommand } from '../commands/delete-milestone/delete-milestone.command';
import { DeleteMilestoneCommandHandler } from '../commands/delete-milestone/delete-milestone.command-handler';
import { DeleteTaskCommand } from '../commands/delete-task/delete-task.command';
import { DeleteTaskCommandHandler } from '../commands/delete-task/delete-task.command-handler';
import { MilestoneEntity } from '../domain/milestone.entity';
import { userActor } from '../domain/plan-change.types';
import { TaskEntity } from '../domain/task.entity';
import { milestoneRepositoryFake, taskRepositoryFake } from './tasks-ports.spec-support';

/**
 * Deleting a task or a milestone at the version the caller read. What breaks this: a
 * delete that lost to somebody's edit reported as done, the caller's `If-Match` not
 * reaching the write, or one outside the caller's scope answering anything but not found.
 * That the write itself is conditional is `tasks.integration.spec.ts`. Synthetic data.
 */
const scope = emptyScope(testId('user-1'), testId('org-1'));
const actor = userActor(testId('user-1'));

type Outcome = 'saved' | 'version-conflict';

function taskDelete(outcome: Outcome, found = true) {
  const task = TaskEntity.createNew({
    now: new Date(),
    organizationId: testId('org-1'),
    projectId: testId('project-1'),
    milestoneId: null,
    status: 'todo',
    title: 'Biometric unlock',
    createdByUserId: testId('user-1'),
    actor,
    origin: 'person',
  });
  const repository = taskRepositoryFake({
    findOneById: async () => (found ? Some(task) : None),
    delete: async () => outcome,
  });
  const run = () =>
    new DeleteTaskCommandHandler(repository).execute(
      new DeleteTaskCommand({ scope, actor, expectedVersion: 3, taskId: task.id }),
    );
  return { entity: task, repository, run };
}

function milestoneDelete(outcome: Outcome, found = true) {
  const milestone = MilestoneEntity.createNew({
    now: new Date(),
    organizationId: testId('org-1'),
    projectId: testId('project-1'),
    name: 'Beta',
    startDate: null,
    targetDate: null,
    createdByUserId: testId('user-1'),
    actor,
  });
  const repository = milestoneRepositoryFake({
    findOneById: async () => (found ? Some(milestone) : None),
    delete: async () => outcome,
  });
  const run = () =>
    new DeleteMilestoneCommandHandler(repository).execute(
      new DeleteMilestoneCommand({ scope, actor, expectedVersion: 3, milestoneId: milestone.id }),
    );
  return { entity: milestone, repository, run };
}

describe.each([
  ['a task', taskDelete, 'TASKS_001'],
  ['a milestone', milestoneDelete, 'TASKS_002'],
] as const)('deleting %s', (_what, setup, notFound) => {
  it('deletes it at the version the caller read, through their scope', async () => {
    const { entity, repository, run } = setup('saved');
    expect(await run()).toBe(entity.id);
    expect(repository.findOneById).toHaveBeenCalledWith(scope, entity.id);
    expect(repository.delete).toHaveBeenCalledWith(entity);
    expect(entity.expectedVersion).toBe(3);
  });

  it('answers a version conflict when somebody edited it since', async () => {
    await expect(setup('version-conflict').run()).rejects.toMatchObject({ code: 'TASKS_008' });
  });

  it('deletes nothing the caller cannot find', async () => {
    const { repository, run } = setup('saved', false);
    await expect(run()).rejects.toMatchObject({ code: notFound });
    expect(repository.delete).not.toHaveBeenCalled();
  });
});
