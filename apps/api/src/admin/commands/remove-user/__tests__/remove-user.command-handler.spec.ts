import type { CommandBus } from '@nestjs/cqrs';
import { AppError } from '@oppenheimer/backend-core';
import { describe, expect, it, vi } from 'vitest';
import { testId } from '../../../../__tests__/ids.spec-support';
import { commandBusFake } from '../../../../__tests__/nest-fakes.spec-support';
import { UserErrors } from '../../../../users/domain/user.errors';
import { adminAuthFake } from '../../../__tests__/admin-ports.spec-support';
import { AdminErrors } from '../../../domain/admin.errors';
import { AdminUpstreamFailedError } from '../../../infrastructure/admin-error.util';
import { RemoveUserCommand } from '../remove-user.command';
import { RemoveUserCommandHandler } from '../remove-user.command-handler';

describe('RemoveUserCommandHandler', () => {
  // The rest of the route is `admin-remove-user.integration.spec.ts`; this is
  // the failure no request can cause.
  it('answers the documented ADMIN_008 when the delete breaks, keeping the cause', async () => {
    const cause = new Error('postgres went away');
    const execute = vi.fn().mockRejectedValue(cause);
    const handler = new RemoveUserCommandHandler(
      adminAuthFake({ assertMayDeleteUsers: async () => undefined }),
      { execute } as Partial<CommandBus> as CommandBus,
    );

    const failure = await handler
      .execute(
        new RemoveUserCommand({ headers: {}, actorId: testId('admin'), userId: testId('someone') }),
      )
      .catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(AdminUpstreamFailedError);
    expect(failure).toMatchObject({ cause });
  });

  // What the reports and the logs trace the refusal by.
  it.each([
    [new AppError(UserErrors.NOT_FOUND), AdminErrors.USER_NOT_FOUND],
    [new AppError(UserErrors.SUPERADMIN_PROTECTED), AdminErrors.SUPERADMIN_PROTECTED],
  ])(
    'keeps the refusal of the users module as the cause of its own (%s)',
    async (cause, answer) => {
      const handler = new RemoveUserCommandHandler(
        adminAuthFake({ assertMayDeleteUsers: async () => undefined }),
        commandBusFake(async () => {
          throw cause;
        }),
      );

      await expect(
        handler.execute(
          new RemoveUserCommand({
            headers: {},
            actorId: testId('admin'),
            userId: testId('someone'),
          }),
        ),
      ).rejects.toMatchObject({ code: answer.code, cause });
    },
  );
});
