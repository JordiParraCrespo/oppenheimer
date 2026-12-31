import { AppError } from '@oppenheimer/backend-core';
import { None, Some } from 'oxide.ts';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { testId } from '../../../../__tests__/ids.spec-support';
import { profileAuthGatewayFake } from '../../../__tests__/profile-collaborators.spec-support';
import { sessionReaderFake } from '../../../__tests__/profile-ports.spec-support';
import type { OwnedSession, SessionReaderPort } from '../../../database/session.repository.port';
import { RevokeSessionCommand } from '../revoke-session.command';
import { RevokeSessionCommandHandler } from '../revoke-session.command-handler';

const OWNED: OwnedSession = {
  id: 'session-2',
  userId: testId('user-uuid'),
  token: 'session-2-token',
  ipAddress: '10.0.0.2',
  userAgent: 'Safari',
  createdAt: new Date('2026-01-01'),
  updatedAt: new Date('2026-01-02'),
  expiresAt: new Date('2026-03-01'),
};

function command(overrides: Partial<ConstructorParameters<typeof RevokeSessionCommand>[0]> = {}) {
  return new RevokeSessionCommand({
    headers: { cookie: 'session=abc' },
    userId: testId('user-uuid'),
    sessionId: 'session-2',
    currentSessionId: 'session-1',
    ...overrides,
  });
}

describe('RevokeSessionCommandHandler', () => {
  let sessions: Pick<SessionReaderPort, 'findOneById'>;
  let profileAuth: ReturnType<typeof profileAuthGatewayFake>;
  let service: RevokeSessionCommandHandler;

  beforeEach(() => {
    sessions = { findOneById: vi.fn().mockResolvedValue(Some(OWNED)) };
    profileAuth = profileAuthGatewayFake({ revokeSession: async () => undefined });
    service = new RevokeSessionCommandHandler(sessionReaderFake(sessions), profileAuth);
  });

  it('revokes by the token it looked up, never one supplied by the caller', async () => {
    await service.execute(command());

    expect(profileAuth.revokeSession).toHaveBeenCalledWith(
      { cookie: 'session=abc' },
      'session-2-token',
    );
  });

  it('refuses to revoke the session making the request', async () => {
    const error = await service
      .execute(command({ sessionId: 'session-1' }))
      .catch((e) => e as AppError);

    expect((error as AppError).code).toBe('PROFILE_007');
    expect(sessions.findOneById).not.toHaveBeenCalled();
    expect(profileAuth.revokeSession).not.toHaveBeenCalled();
  });

  it('reports an unknown session as not found', async () => {
    vi.mocked(sessions.findOneById).mockResolvedValue(None);

    const error = await service.execute(command()).catch((e) => e as AppError);

    expect((error as AppError).code).toBe('PROFILE_003');
  });

  it('reports someone else’s session as not found, not forbidden', async () => {
    vi.mocked(sessions.findOneById).mockResolvedValue(
      Some({ ...OWNED, userId: testId('someone-else') }),
    );

    const error = await service.execute(command()).catch((e) => e as AppError);

    expect((error as AppError).code).toBe('PROFILE_003');
    expect(profileAuth.revokeSession).not.toHaveBeenCalled();
  });

  it('still revokes when the caller has no session of its own', async () => {
    await service.execute(command({ currentSessionId: null }));

    expect(profileAuth.revokeSession).toHaveBeenCalled();
  });
});
