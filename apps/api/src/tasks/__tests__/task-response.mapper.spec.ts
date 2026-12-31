import { describe, expect, it } from 'vitest';
import { userActor } from '../domain/plan-change.types';
import { TaskEntity } from '../domain/task.entity';
import { TaskResponseMapper } from '../dtos/task-response.mapper';

/** Starting a task answers the session to open: lost, the console has nowhere to go. */
describe('TaskResponseMapper', () => {
  it('answers a started task with its session and the hints of the start', () => {
    const mapper = new TaskResponseMapper();
    const task = TaskEntity.createNew({
      now: new Date('2026-12-07T09:00:00Z'),
      organizationId: 'org-1',
      projectId: 'project-1',
      milestoneId: null,
      status: 'todo',
      title: 'Biometric unlock',
      createdByUserId: 'user-1',
      actor: userActor('user-1'),
      origin: 'person',
    });

    expect(mapper.toStartedResponse(task, { sessionId: 's-1', hints: ['slow'] })).toStrictEqual({
      task: mapper.toResponse(task),
      sessionId: 's-1',
      hints: ['slow'],
    });
  });
});
