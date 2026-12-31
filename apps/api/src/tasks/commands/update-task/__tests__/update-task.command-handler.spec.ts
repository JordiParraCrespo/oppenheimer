import { emptyScope } from '@oppenheimer/backend-authz';
import { Duration, FakeClock, Time } from '@oppenheimer/backend-core';
import { Some } from 'oxide.ts';
import { describe, expect, it } from 'vitest';
import { projectLookupFake } from '../../../../projects/__tests__/projects-ports.spec-support';
import { ProjectEntity } from '../../../../projects/domain/project.entity';
import {
  milestoneRepositoryFake,
  taskRepositoryFake,
} from '../../../__tests__/tasks-ports.spec-support';
import { TaskFilingResolver } from '../../../application/task-filing.resolver';
import { userActor } from '../../../domain/plan-change.types';
import { TaskEntity } from '../../../domain/task.entity';
import { UpdateTaskCommand } from '../update-task.command';
import { UpdateTaskCommandHandler } from '../update-task.command-handler';

const NOW = Time.fromDate(new Date('2026-12-07T09:00:00Z'));
const actor = userActor('user-1');

describe('UpdateTaskCommandHandler', () => {
  // What breaks this: one instant for the whole request. Analytics orders a
  // task's changes by time and then by a random id, so the move would come
  // before the edit half the time, and the task count under the project it left.
  it('dates the move to another project, and the block, after the edit they came with', async () => {
    const clock = new FakeClock(NOW);
    const task = TaskEntity.createNew({
      now: new Date('2026-12-01T09:00:00Z'),
      organizationId: 'org-1',
      projectId: 'project-1',
      milestoneId: null,
      status: 'todo',
      title: 'Biometric unlock',
      createdByUserId: 'user-1',
      actor,
      origin: 'person',
    });
    task.clearChanges();
    const tasks = taskRepositoryFake({
      findOneById: async () => Some(task),
      saveFields: async () => 'saved',
    });
    const target = ProjectEntity.createNew({
      organizationId: 'org-1',
      name: 'Payments',
      slug: 'payments',
      repositories: [],
    });
    const projects = projectLookupFake({
      findOneById: async () => {
        clock.advance(Duration.milliseconds(3));
        return Some(target);
      },
    });
    const handler = new UpdateTaskCommandHandler(
      tasks,
      new TaskFilingResolver(projects, milestoneRepositoryFake()),
      clock,
    );

    await handler.execute(
      new UpdateTaskCommand({
        scope: emptyScope('user-1', 'org-1'),
        actor,
        origin: 'person',
        taskId: task.id,
        changes: {
          dueDate: '2026-12-10',
          focusDate: '2026-12-08',
          projectId: target.id,
          blockedReason: 'Waiting for the keys',
        },
      }),
    );

    const later = NOW.add(Duration.milliseconds(3)).toDate();
    expect(task.changesToLog.map((change) => [change.kind, change.occurredAt])).toEqual([
      ['rescheduled', NOW.toDate()],
      ['focused', NOW.toDate()],
      ['reassigned', later],
      ['blocked', later],
    ]);
  });
});
