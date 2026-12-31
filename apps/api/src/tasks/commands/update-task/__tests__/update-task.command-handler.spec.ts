import { emptyScope } from '@oppenheimer/backend-authz';
import { FakeClock, Time } from '@oppenheimer/backend-core';
import { Some } from 'oxide.ts';
import { describe, expect, it } from 'vitest';
import { testId } from '../../../../__tests__/ids.spec-support';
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
const actor = userActor(testId('user-1'));

function setup() {
  const task = TaskEntity.createNew({
    now: new Date('2026-12-01T09:00:00Z'),
    organizationId: testId('org-1'),
    projectId: testId('project-1'),
    milestoneId: 'milestone-1',
    status: 'todo',
    title: 'Biometric unlock',
    createdByUserId: testId('user-1'),
    actor,
    origin: 'person',
  });
  task.clearChanges();
  const tasks = taskRepositoryFake({
    findOneById: async () => Some(task),
    saveFields: async () => 'saved',
  });
  const target = ProjectEntity.createNew({
    organizationId: testId('org-1'),
    name: 'Payments',
    slug: 'payments',
    repositories: [],
  });
  const projects = projectLookupFake({ findOneById: async () => Some(target) });
  const handler = new UpdateTaskCommandHandler(
    tasks,
    new TaskFilingResolver(projects, milestoneRepositoryFake()),
    new FakeClock(NOW),
  );
  const update = (changes: UpdateTaskCommand['changes']) =>
    handler.execute(
      new UpdateTaskCommand({
        scope: emptyScope(testId('user-1'), testId('org-1')),
        actor,
        origin: 'person',
        taskId: task.id,
        changes,
      }),
    );
  return { task, tasks, projects, target, update };
}

describe('UpdateTaskCommandHandler', () => {
  // What breaks this: an edit logged before the move. The changes of one request
  // share an instant and Analytics takes the project of a task's last change, so
  // half the time the task would count under the project it left.
  it('logs every change of an edit that moves the task under the project it moved to', async () => {
    const { task, target, update } = setup();

    await update({
      dueDate: '2026-12-10',
      focusDate: '2026-12-08',
      projectId: target.id,
      blockedReason: 'Waiting for the keys',
    });

    expect(
      task.changesToLog.map((change) => [change.kind, change.projectId, change.milestoneId]),
    ).toEqual([
      ['reassigned', target.id, null],
      ['rescheduled', target.id, null],
      ['focused', target.id, null],
      ['blocked', target.id, null],
    ]);
    expect(task.changesToLog[0]?.payload).toEqual({
      from: { projectId: 'project-1', milestoneId: 'milestone-1' },
      to: { projectId: target.id, milestoneId: null },
    });
  });

  it('takes a task off its milestone and leaves it in its project', async () => {
    const { task, tasks, update } = setup();
    await update({ milestoneId: null });
    expect([task.projectId, task.milestoneId]).toEqual(['project-1', null]);
    expect(tasks.saveFields).toHaveBeenCalledWith(task);
  });

  it('keeps the milestone of a task filed again under the project it is in', async () => {
    const { task, projects, target, update } = setup();
    task.file(target.id, 'milestone-1', NOW.toDate());
    task.clearChanges();
    await update({ projectId: target.id });
    expect(projects.findOneById).toHaveBeenCalled();
    expect([task.projectId, task.milestoneId]).toEqual([target.id, 'milestone-1']);
    expect(task.changesToLog).toEqual([]);
  });
});
