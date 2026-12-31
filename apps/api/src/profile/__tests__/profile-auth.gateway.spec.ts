import { beforeEach, describe, expect, it, vi } from 'vitest';
import { testId } from '../../__tests__/ids.spec-support';
import { delegatedSessionAdapterFake } from '../../auth/__tests__/auth-collaborators.spec-support';
import {
  type SessionCacheFake,
  sessionCacheFake,
} from '../../auth/__tests__/auth-ports.spec-support';
import { ProfileAuthGateway } from '../infrastructure/profile-auth.gateway';

// `auth.api.*` reaches a real Better Auth instance (and its database pool) at
// module load, so the calls are stubbed; what is under test here is which
// caches the façade evicts, not what Better Auth does.
const changePassword = vi.fn();
const revokeSession = vi.fn();
const revokeOtherSessions = vi.fn();

vi.mock('../../auth/infrastructure/better-auth.config', () => ({
  auth: {
    api: {
      changePassword: (...args: unknown[]) => changePassword(...args),
      revokeSession: (...args: unknown[]) => revokeSession(...args),
      revokeOtherSessions: (...args: unknown[]) => revokeOtherSessions(...args),
    },
  },
}));

describe('ProfileAuthGateway', () => {
  let delegatedSessions: ReturnType<typeof delegatedSessionAdapterFake>;
  let sessionCache: SessionCacheFake;
  let facade: ProfileAuthGateway;

  beforeEach(() => {
    vi.clearAllMocks();
    changePassword.mockResolvedValue({
      headers: new Headers([['set-cookie', 'session_token=new; Path=/; HttpOnly']]),
      response: { status: true },
    });
    delegatedSessions = delegatedSessionAdapterFake({ invalidateForUser: async () => undefined });
    sessionCache = sessionCacheFake({ revokeOtherSessions: async () => undefined });
    facade = new ProfileAuthGateway(delegatedSessions, sessionCache);
  });

  describe('changePassword', () => {
    it('hands back the reissued session cookie', async () => {
      const cookies = await facade.changePassword(
        {},
        {
          userId: testId('user-1'),
          currentPassword: 'old',
          newPassword: 'new',
          revokeOtherSessions: true,
        },
      );

      expect(changePassword).toHaveBeenCalledWith(expect.objectContaining({ returnHeaders: true }));
      expect(cookies).toEqual(['session_token=new; Path=/; HttpOnly']);
    });

    it('evicts the caller’s delegated sessions when it revoked the others', async () => {
      await facade.changePassword(
        {},
        {
          userId: testId('user-1'),
          currentPassword: 'old',
          newPassword: 'new',
          revokeOtherSessions: true,
        },
      );

      expect(delegatedSessions.invalidateForUser).toHaveBeenCalledWith('user-1');
    });

    it('evicts nothing when the other sessions were kept', async () => {
      await facade.changePassword(
        {},
        {
          userId: testId('user-1'),
          currentPassword: 'old',
          newPassword: 'new',
          revokeOtherSessions: false,
        },
      );

      expect(delegatedSessions.invalidateForUser).not.toHaveBeenCalled();
    });

    it('does not evict when the password change failed', async () => {
      changePassword.mockRejectedValueOnce(new Error('wrong password'));

      await expect(
        facade.changePassword(
          {},
          {
            userId: testId('user-1'),
            currentPassword: 'wrong',
            newPassword: 'new',
            revokeOtherSessions: true,
          },
        ),
      ).rejects.toBeDefined();

      expect(delegatedSessions.invalidateForUser).not.toHaveBeenCalled();
    });
  });

  describe('revokeOtherSessions', () => {
    it('evicts the caller’s delegated sessions', async () => {
      await facade.revokeOtherSessions({}, testId('user-1'), 'session-1');

      expect(delegatedSessions.invalidateForUser).toHaveBeenCalledWith('user-1');
    });

    it('sweeps the sessions Better Auth’s cache index missed, sparing this one', async () => {
      await facade.revokeOtherSessions({}, testId('user-1'), 'session-1');

      expect(revokeOtherSessions).toHaveBeenCalled();
      expect(sessionCache.revokeOtherSessions).toHaveBeenCalledWith('user-1', 'session-1');
    });

    it('sweeps nothing when the current session is not known', async () => {
      await facade.revokeOtherSessions({}, testId('user-1'), undefined);

      expect(sessionCache.revokeOtherSessions).not.toHaveBeenCalled();
    });
  });

  describe('revokeSession', () => {
    it('evicts nothing', async () => {
      await facade.revokeSession({}, 'session-token');

      expect(delegatedSessions.invalidateForUser).not.toHaveBeenCalled();
    });
  });
});
