import type { CommandBus } from '@nestjs/cqrs';
import { describe, expect, it, vi } from 'vitest';
import { adminAuthFake } from '../../../__tests__/admin-ports.spec-support';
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
      .execute(new RemoveUserCommand({ headers: {}, actorId: 'admin', userId: 'someone' }))
      .catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(AdminUpstreamFailedError);
    expect(failure).toMatchObject({ cause });
  });
});
