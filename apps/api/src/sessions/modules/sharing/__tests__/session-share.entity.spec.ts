import { Duration, Time } from '@oppenheimer/backend-core';
import type { UserId } from '@oppenheimer/shared';
import { describe, expect, it } from 'vitest';
import { testId } from '../../../../__tests__/ids.spec-support';
import { SessionShareEntity, type SessionShareSettings } from '../domain/session-share.entity';

/**
 * Who a share opens for, and what it lets them do. A wrong answer here is a
 * terminal on somebody's machine handed to a person it was not shared with.
 */

const NOW = new Date('2026-10-13T12:00:00Z');
const ALICE = {
  userId: testId<UserId>('u-alice'),
  email: 'Alice@Example.com',
  emailVerified: true,
};

function share(settings: Partial<SessionShareSettings> = {}) {
  return SessionShareEntity.share({
    organizationId: testId('org-1'),
    sessionId: testId('session-1'),
    sharedByUserId: testId('u-owner'),
    settings: { audience: 'link', access: 'read', lifetime: '24h', ...settings },
    now: NOW,
  });
}

describe('SessionShareEntity', () => {
  it('opens for anyone signed in when shared as a link', () => {
    expect(share().refusalFor(ALICE, NOW)).toBeNull();
  });

  it('opens only for the people it names, by verified email, whatever its case', () => {
    const named = share({ audience: 'people', people: ['alice@example.com'] });
    expect(named.refusalFor(ALICE, NOW)).toBeNull();
    expect(named.refusalFor({ ...ALICE, email: 'bob@example.com' }, NOW)).toBe('not_invited');
    // Regression guard: an unverified address is a claim anybody can make at sign-up.
    expect(named.refusalFor({ ...ALICE, emailVerified: false }, NOW)).toBe('not_invited');
  });

  it('opens nothing once expired', () => {
    const hour = share({ lifetime: '1h' });
    const end = Time.fromDate(NOW).add(Duration.hours(1));
    expect(hour.refusalFor(ALICE, end.subtract(Duration.milliseconds(1)).toDate())).toBeNull();
    expect(hour.refusalFor(ALICE, end.toDate())).toBe('gone');
    expect(share({ lifetime: null }).refusalFor(ALICE, new Date('2030-01-01'))).toBeNull();
  });

  it('lets only named people write, and never past a day', () => {
    // A link that types would be a shell for whoever finds the address.
    expect(() => share({ access: 'write', lifetime: '1h' })).toThrow(
      expect.objectContaining({ code: 'GENERIC.ARGUMENT_INVALID' }),
    );
    const people = { audience: 'people' as const, people: ['alice@example.com'] };
    expect(() => share({ ...people, access: 'write', lifetime: '7d' })).toThrow(
      expect.objectContaining({ code: 'GENERIC.ARGUMENT_OUT_OF_RANGE' }),
    );
    expect(() => share({ ...people, access: 'write', lifetime: null })).toThrow(
      expect.objectContaining({ code: 'GENERIC.ARGUMENT_OUT_OF_RANGE' }),
    );
    const writing = share({ ...people, access: 'write', lifetime: '24h' });
    expect(writing.expiresAt).toEqual(Time.fromDate(NOW).add(Duration.hours(24)).toDate());
  });

  it('narrows its people without touching access or expiry, and keeps at least one', () => {
    const named = share({ audience: 'people', people: ['a@x.dev', 'b@x.dev'], lifetime: '8h' });
    const expiresAt = named.expiresAt;
    named.setPeople(['B@x.dev']);
    expect(named.people).toEqual(['b@x.dev']);
    expect(named.expiresAt).toEqual(expiresAt);
    expect(() => named.setPeople([])).toThrow(
      expect.objectContaining({ code: 'GENERIC.ARGUMENT_NOT_PROVIDED' }),
    );
    expect(() => share().setPeople(['a@x.dev'])).toThrow(
      expect.objectContaining({ code: 'GENERIC.ARGUMENT_INVALID' }),
    );
  });
});
