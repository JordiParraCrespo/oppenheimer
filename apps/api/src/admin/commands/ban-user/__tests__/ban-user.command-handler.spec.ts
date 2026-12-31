import { describe, expect, it, vi } from 'vitest';
import { testId } from '../../../../__tests__/ids.spec-support';
import { adminAuthFake } from '../../../__tests__/admin-ports.spec-support';
import { BanUserCommand } from '../ban-user.command';
import { BanUserCommandHandler } from '../ban-user.command-handler';

describe('BanUserCommandHandler', () => {
  it('bans the account with the reason and expiry given, and answers its id', async () => {
    const admin = { ban: vi.fn().mockResolvedValue(undefined) };
    const headers = { cookie: 'session=abc' };

    const id = await new BanUserCommandHandler(adminAuthFake(admin)).execute(
      new BanUserCommand({ headers, userId: testId('u1'), banReason: 'abuse', banExpiresIn: 3600 }),
    );

    expect(id).toBe('u1');
    expect(admin.ban).toHaveBeenCalledWith(headers, 'u1', {
      banReason: 'abuse',
      banExpiresIn: 3600,
    });
  });
});
