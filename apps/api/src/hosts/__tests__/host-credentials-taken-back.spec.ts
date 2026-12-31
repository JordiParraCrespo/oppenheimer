/**
 * Two things take an account's machines away without a person pressing Remove
 * host: a password reset and the account's deletion. A reset takes back what was
 * paired with a token minted up to it, however late the outbox delivers it. That a failed reset is retried is
 * `src/__tests__/password-reset-listeners.spec.ts`.
 */
import { Logger } from '@nestjs/common';
import { FakeClock, Time } from '@oppenheimer/backend-core';
import { VersionConflictException } from '@oppenheimer/backend-ddd';
import { Some } from 'oxide.ts';
import { describe, expect, it, vi } from 'vitest';
import { testId } from '../../__tests__/ids.spec-support';
import { PasswordResetDomainEvent } from '../../auth/domain/events/password-reset.domain-event';
import { PasswordResetUnpairsHostsDomainEventHandler } from '../application/event-handlers/password-reset.domain-event-handler';
import { HostAccountErasure } from '../application/unpairing/host-account-erasure.resolver';
import { pairedHost } from './host-rows.spec-support';
import { hostPairingTokenRepositoryFake, hostRepositoryFake } from './hosts-ports.spec-support';

const NOW = new Date('2026-12-01T10:00:00Z');
const clock = () => new FakeClock(Time.fromDate(NOW));

describe('PasswordResetUnpairsHostsDomainEventHandler', () => {
  it('takes back, at the instant of the delivery, what a token minted up to the reset paired', async () => {
    vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    const resetAt = '2026-12-01T09:00:00.000Z';
    const host = pairedHost(testId('host-1'), { issuedVerified: false });
    const tokens = hostPairingTokenRepositoryFake({ revokeUnspentIssuedUnverified: async () => 1 });
    const hosts = hostRepositoryFake({
      findPairedIssuedUnverifiedBySystem: async () => [host],
      findOneByIdForMachine: async () => Some(host),
      save: async (entity) => entity,
    });

    await new PasswordResetUnpairsHostsDomainEventHandler(tokens, hosts, clock()).handle(
      new PasswordResetDomainEvent({ aggregateId: 'user-1', userId: testId('user-1'), resetAt }),
    );

    expect(tokens.revokeUnspentIssuedUnverified).toHaveBeenCalledWith(
      'user-1',
      new Date(resetAt),
      NOW,
    );
    expect(hosts.findPairedIssuedUnverifiedBySystem).toHaveBeenCalledWith(
      'user-1',
      new Date(resetAt),
    );
    expect(host.unpairedAt).toEqual(NOW);
  });

  // Regression: one machine that could not be unpaired left every one after it paired.
  it('unpairs the other machines when one fails, and throws that failure for a redelivery', async () => {
    vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    const broken = pairedHost(testId('host-1'), { issuedVerified: false });
    const next = pairedHost(testId('host-2'), { issuedVerified: false });
    const hosts = hostRepositoryFake({
      findPairedIssuedUnverifiedBySystem: async () => [broken, next],
      findOneByIdForMachine: async (id) => Some(id === broken.id ? broken : next),
      save: async (entity) => {
        if (entity.id === broken.id) throw new Error('the connection was lost');
        return entity;
      },
    });

    await expect(
      new PasswordResetUnpairsHostsDomainEventHandler(
        hostPairingTokenRepositoryFake({ revokeUnspentIssuedUnverified: async () => 0 }),
        hosts,
        clock(),
      ).handle(
        new PasswordResetDomainEvent({
          aggregateId: 'user-1',
          userId: testId('user-1'),
          resetAt: '2026-12-01T09:00:00.000Z',
        }),
      ),
    ).rejects.toThrow('the connection was lost');

    expect(next.unpairedAt).toEqual(NOW);
  });
});

describe('HostAccountErasure', () => {
  it('unpairs each machine the account still has paired, now', async () => {
    const earlier = new Date('2026-11-01T10:00:00Z');
    const paired = pairedHost(testId('host-1'));
    const gone = pairedHost(testId('host-2'), { unpairedAt: earlier });
    const hosts = hostRepositoryFake({
      findOwnedBySystem: async () => [paired, gone],
      findOneByIdForMachine: async () => Some(paired),
      save: async (entity) => entity,
    });

    await new HostAccountErasure(hosts, clock()).eraseFor(testId('owner-1'));

    expect(hosts.save).toHaveBeenCalledTimes(1);
    expect(paired.unpairedAt).toEqual(NOW);
    expect(gone.unpairedAt).toEqual(earlier);
  });

  it('stops without a host error when a write is lost twice: the dialog names no host', async () => {
    const hosts = hostRepositoryFake({
      findOwnedBySystem: async () => [pairedHost(testId('host-1'))],
      findOneByIdForMachine: async () => Some(pairedHost(testId('host-1'))),
      save: async () => {
        throw new VersionConflictException('stale');
      },
    });

    await expect(
      new HostAccountErasure(hosts, clock()).eraseFor(testId('owner-1')),
    ).rejects.toMatchObject({
      code: 'GENERIC.VERSION_CONFLICT',
    });
    expect(hosts.save).toHaveBeenCalledTimes(2);
  });
});
