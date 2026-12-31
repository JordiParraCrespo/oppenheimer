import { describe, expect, it, vi } from 'vitest';
import { testId } from '../../../../__tests__/ids.spec-support';
import { adminAuthFake } from '../../../__tests__/admin-ports.spec-support';
import { RevokeUserSessionCommand } from '../revoke-user-session.command';
import { RevokeUserSessionCommandHandler } from '../revoke-user-session.command-handler';

describe('RevokeUserSessionCommandHandler', () => {
  it('revokes the session the client named by id', async () => {
    const headers = { cookie: 'session=abc' };
    const admin = { revokeSessionById: vi.fn().mockResolvedValue({ success: true }) };
    const handler = new RevokeUserSessionCommandHandler(adminAuthFake(admin));

    const result = await handler.execute(
      new RevokeUserSessionCommand({ headers, userId: testId('u1'), sessionId: 's2' }),
    );

    expect(result).toEqual({ success: true });
    expect(admin.revokeSessionById).toHaveBeenCalledWith(headers, 'u1', 's2');
  });
});
