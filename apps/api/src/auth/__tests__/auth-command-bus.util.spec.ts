import { Logger } from '@nestjs/common';
import type { UserId } from '@oppenheimer/shared';
import { testId } from '../../__tests__/ids.spec-support';
import { commandBusFake } from '../../__tests__/nest-fakes.spec-support';
import { RotateDelegatedSessionsCommand } from '../commands/rotate-delegated-sessions/rotate-delegated-sessions.command';
import {
  AuthCommandBusBridge,
  dispatchFromAuthHook,
  dispatchFromAuthHookOrFail,
} from '../infrastructure/auth-command-bus.util';

/**
 * How a use case a Better Auth hook owed is reported when it fails: once, with
 * its stack and the account's id. What breaks this: a second line for one
 * failure, or a failed sign-up nobody can trace to an account.
 */
describe('a use case dispatched from an auth hook', () => {
  const failure = new Error('no workspace');
  const bridge = new AuthCommandBusBridge(
    commandBusFake(async () => {
      throw failure;
    }),
  );
  const command = new RotateDelegatedSessionsCommand({ userId: testId('user-1') });
  const context = {
    description: 'complete sign-up for a new account',
    userId: testId<UserId>('user-1'),
  };
  const reported = [
    [
      {
        message: 'A use case an auth hook owed failed',
        task: 'complete sign-up for a new account',
        userId: 'user-1',
      },
      failure.stack,
    ],
  ];
  let error: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    error = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    bridge.onModuleInit();
  });
  afterEach(() => {
    bridge.onApplicationShutdown();
    error.mockRestore();
  });

  it('is logged once and dropped when the hook is best-effort', async () => {
    await expect(dispatchFromAuthHook(command, context)).resolves.toBeUndefined();
    expect(error.mock.calls).toStrictEqual(reported);
  });

  it('is logged once and thrown when the endpoint waits for it', async () => {
    await expect(dispatchFromAuthHookOrFail(command, context)).rejects.toBe(failure);
    expect(error.mock.calls).toStrictEqual(reported);
  });
});
