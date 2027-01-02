import { describe, expect, it } from 'vitest';
import { testId } from '../../__tests__/ids.spec-support';
import { userActor } from '../domain/plan-change.types';
import { TaskEntity } from '../domain/task.entity';
import { TaskResponseMapper } from '../dtos/task-response.mapper';

/** Starting a task answers the session to open: lost, the console has nowhere to go. */
describe('TaskResponseMapper', () => {
  it('answers a started task with its session and the hints of the start', () => {
    const mapper = new TaskResponseMapper();
    const task = TaskEntity.createNew({
      now: new Date('2026-12-07T09:00:00Z'),
      organizationId: testId('org-1'),
      projectId: testId('project-1'),
      milestoneId: null,
      status: 'todo',
      title: 'Biometric unlock',
      createdByUserId: testId('user-1'),
      actor: userActor(testId('user-1')),
      origin: 'person',
    });

    expect(
      mapper.toStartedResponse(task, { sessionId: testId('s-1'), hints: ['slow'] }),
    ).toStrictEqual({
      task: mapper.toResponse(task),
      sessionId: 's-1',
      hints: ['slow'],
    });
  });
});
