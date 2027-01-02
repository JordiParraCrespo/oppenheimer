import type { AccessScope } from '@oppenheimer/backend-authz';
import { Duration, FakeClock, Time } from '@oppenheimer/backend-core';
import { None, Some } from 'oxide.ts';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { testId } from '../../../../__tests__/ids.spec-support';
import { hostPairingTokenRepositoryFake } from '../../../__tests__/hosts-ports.spec-support';
import type { HostPairingTokenRepositoryPort } from '../../../database/host-pairing-token.repository.port';
import { HostPairingTokenEntity } from '../../../domain/pairing/host-pairing-token.entity';
import { RevokePairingTokenCommand } from '../revoke-pairing-token.command';
import { RevokePairingTokenCommandHandler } from '../revoke-pairing-token.command-handler';

const NOW = new Date('2026-12-01T10:00:00Z');

function scope(): AccessScope {
  return {
    userId: testId('jordi'),
    organizationId: null,
    teamIds: [],
    grants: new Map(),
    bypass: false,
  };
}

function token(revokedAt: Date | null = null) {
  return HostPairingTokenEntity.create({
    id: 'token-1',
    props: {
      ownerUserId: testId('jordi'),
      intendedName: 'Dev box',
      prefix: 'opr_reg_abcdef',
      tokenHash: 'h'.repeat(64),
      createdFromIp: null,
      redeemedFromIp: null,
      expiresAt: Time.now().add(Duration.hours(1)).toDate(),
      revokedAt,
      redeemedAt: null,
      redeemedHostId: null,
      issuedVerified: true,
    },
  });
}

describe('RevokePairingTokenCommandHandler', () => {
  let tokens: Pick<HostPairingTokenRepositoryPort, 'findOneById' | 'revoke'>;
  let handler: RevokePairingTokenCommandHandler;

  beforeEach(() => {
    tokens = {
      findOneById: vi.fn().mockResolvedValue(Some(token())),
      revoke: vi.fn().mockResolvedValue(undefined),
    };
    handler = new RevokePairingTokenCommandHandler(
      hostPairingTokenRepositoryFake(tokens),
      new FakeClock(Time.fromDate(NOW)),
    );
  });

  const command = () => new RevokePairingTokenCommand({ scope: scope(), tokenId: 'token-1' });

  it('writes the column the redemption statement reads', async () => {
    await handler.execute(command());

    const [revoked] = vi.mocked(tokens.revoke).mock.calls[0];
    expect(revoked.revokedAt).toEqual(NOW);
    expect(revoked.updatedAt).toEqual(NOW);
  });

  it('reads through the caller’s own scope', async () => {
    await handler.execute(command());

    expect(tokens.findOneById).toHaveBeenCalledWith(
      expect.objectContaining({ userId: 'jordi' }),
      'token-1',
    );
  });

  it('keeps the first revocation when asked twice', async () => {
    const already = new Date('2026-09-01T00:00:00Z');
    vi.mocked(tokens.findOneById).mockResolvedValue(Some(token(already)));

    await handler.execute(command());

    const [revoked] = vi.mocked(tokens.revoke).mock.calls[0];
    expect(revoked.revokedAt).toEqual(already);
  });

  it('reports somebody else’s token as missing', async () => {
    vi.mocked(tokens.findOneById).mockResolvedValue(None);

    await expect(handler.execute(command())).rejects.toMatchObject({ code: 'HOSTS_002' });
  });
});
