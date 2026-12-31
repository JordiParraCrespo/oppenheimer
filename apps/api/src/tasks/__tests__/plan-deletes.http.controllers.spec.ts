import { emptyScope } from '@oppenheimer/backend-authz';
import { describe, expect, it, vi } from 'vitest';
import { testId } from '../../__tests__/ids.spec-support';
import { DeleteMilestoneHttpController } from '../commands/delete-milestone/delete-milestone.http.controller';
import { DeleteTaskHttpController } from '../commands/delete-task/delete-task.http.controller';

describe.each([
  ['a task', DeleteTaskHttpController],
  ['a milestone', DeleteMilestoneHttpController],
] as const)('the route that deletes %s', (_what, Controller) => {
  // What breaks this: a delete from a page left open takes away what somebody has just edited.
  it('hands on the version `If-Match` names, and none when it is not sent', async () => {
    const commandBus = { execute: vi.fn(async () => undefined) };
    const controller = new Controller(commandBus as never);
    const scope = emptyScope(testId('user-1'), testId('org-1'));
    await controller.delete(scope, testId('user-1'), testId('row-1'), '"3"');
    await controller.delete(scope, testId('user-1'), testId('row-1'));
    expect(commandBus.execute.mock.calls).toMatchObject([
      [{ expectedVersion: 3 }],
      [{ expectedVersion: null }],
    ]);
  });
});
