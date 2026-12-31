import { type Clock, Duration, FakeClock, systemClock, Time } from '@oppenheimer/backend-core';
import type { UserId } from '@oppenheimer/shared';
import { None, Some } from 'oxide.ts';
import { describe, expect, it, vi } from 'vitest';
import { testId } from '../../../../../__tests__/ids.spec-support';
import { sessionShareRepositoryFake } from '../../__tests__/sharing-ports.spec-support';
import { SessionShareEntity } from '../../domain/session-share.entity';
import { SessionShareAdmissionResolver } from '../session-share-admission.resolver';

/**
 * The relay's minute-by-minute question about a guest's open terminal: does
 * the share still open this session for them, with the access their ticket
 * was minted with? A wrong yes keeps a shell open after its owner took it back.
 */

const GUEST = { userId: testId<UserId>('u-guest'), email: 'ada@example.com', emailVerified: true };

function writing(sharedByUserId = 'u-owner') {
  return SessionShareEntity.share({
    now: new Date(),
    organizationId: testId('org-1'),
    sessionId: testId('session-1'),
    sharedByUserId: testId(sharedByUserId),
    settings: { audience: 'people', access: 'write', people: [GUEST.email], lifetime: '1h' },
  });
}

function resolverOver(share: SessionShareEntity | null, clock: Clock = systemClock) {
  const shares = { findOneById: vi.fn().mockResolvedValue(share ? Some(share) : None) };
  return new SessionShareAdmissionResolver(sessionShareRepositoryFake(shares), clock);
}

describe('SessionShareAdmissionResolver.shareAdmits', () => {
  it('admits a typing ticket while the share still lets its guest type', async () => {
    const share = writing();
    await expect(
      resolverOver(share).shareAdmits(
        share.id,
        testId('session-1'),
        testId('u-owner'),
        GUEST,
        false,
      ),
    ).resolves.toBe(true);
  });

  it('ends a typing ticket once the share is narrowed to watching, and keeps a watching one', async () => {
    const share = SessionShareEntity.share({
      now: new Date(),
      organizationId: testId('org-1'),
      sessionId: testId('session-1'),
      sharedByUserId: testId('u-owner'),
      settings: { audience: 'people', access: 'read', people: [GUEST.email], lifetime: '24h' },
    });
    const resolver = resolverOver(share);
    await expect(
      resolver.shareAdmits(share.id, testId('session-1'), testId('u-owner'), GUEST, false),
    ).resolves.toBe(false);
    await expect(
      resolver.shareAdmits(share.id, testId('session-1'), testId('u-owner'), GUEST, true),
    ).resolves.toBe(true);
  });

  it('ends it once the guest is taken off the list, or the share is stopped', async () => {
    const share = writing();
    share.setPeople(['someone@else.dev']);
    await expect(
      resolverOver(share).shareAdmits(
        share.id,
        testId('session-1'),
        testId('u-owner'),
        GUEST,
        true,
      ),
    ).resolves.toBe(false);
    await expect(
      resolverOver(null).shareAdmits(share.id, testId('session-1'), testId('u-owner'), GUEST, true),
    ).resolves.toBe(false);
  });

  it('ends it once the share runs out, with nobody stopping it', async () => {
    const share = writing();
    const clock = new FakeClock(Time.now().add(Duration.minutes(59)));
    const admits = () =>
      resolverOver(share, clock).shareAdmits(
        share.id,
        testId('session-1'),
        testId('u-owner'),
        GUEST,
        true,
      );
    await expect(admits()).resolves.toBe(true);
    clock.advance(Duration.minutes(2));
    await expect(admits()).resolves.toBe(false);
  });

  it('ends a terminal opened as one member once another member shares it again', async () => {
    const share = writing('u-other');
    const resolver = resolverOver(share);
    await expect(
      resolver.shareAdmits(share.id, testId('session-1'), testId('u-owner'), GUEST, false),
    ).resolves.toBe(false);
    await expect(
      resolver.shareAdmits(share.id, testId('session-1'), testId('u-other'), GUEST, false),
    ).resolves.toBe(true);
  });

  it('never admits a share of another session', async () => {
    const share = writing();
    await expect(
      resolverOver(share).shareAdmits(
        share.id,
        testId('session-2'),
        testId('u-owner'),
        GUEST,
        true,
      ),
    ).resolves.toBe(false);
  });
});
