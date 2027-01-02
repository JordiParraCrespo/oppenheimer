import { Duration, Time } from '@oppenheimer/backend-core';
import { describe, expect, it } from 'vitest';
import { testId } from '../../__tests__/ids.spec-support';
import {
  ApiTokenEntity,
  isLastUseStale,
  LAST_USED_GRANULARITY_MS,
} from '../domain/api-token.entity';
import { API_TOKEN_PREFIX, hashApiTokenSecret } from '../domain/api-token-secret.factory';
import { ApiTokenRevokedDomainEvent } from '../domain/events/api-token-revoked.domain-event';

const issue = (overrides: Partial<Parameters<typeof ApiTokenEntity.issue>[0]> = {}) =>
  ApiTokenEntity.issue({
    userId: testId('user-1'),
    name: 'CI deploy',
    scopes: ['users:read'],
    now: new Date('2026-01-01T00:00:00Z'),
    ...overrides,
  });

const notProvided = expect.objectContaining({ code: 'GENERIC.ARGUMENT_NOT_PROVIDED' });

describe('ApiTokenEntity.issue', () => {
  it('returns a namespaced secret and stores only its digest', () => {
    const { token, secret } = issue();

    expect(secret.startsWith(`${API_TOKEN_PREFIX}_`)).toBe(true);
    expect(token.tokenHash).toBe(hashApiTokenSecret(secret));
    expect(token.tokenHash).not.toContain(secret);
  });

  it('keeps a non-secret display prefix that the secret starts with', () => {
    const { token, secret } = issue();
    expect(secret.startsWith(token.prefix)).toBe(true);
    expect(token.prefix.length).toBeLessThan(secret.length);
  });

  it('mints a different secret every time', () => {
    expect(issue().secret).not.toBe(issue().secret);
  });

  it('sorts scopes into catalog order so stored lists are stable', () => {
    const { token } = issue({ scopes: ['users:read', 'profile:read'] });
    expect(token.scopes).toEqual(['profile:read', 'users:read']);
  });

  it('does not expire by default', () => {
    expect(issue().token.expiresAt).toBeNull();
  });

  it('computes the expiry from the requested lifetime', () => {
    const now = new Date('2026-01-01T00:00:00Z');
    const { token } = issue({ expiresInDays: 30, now });
    expect(token.expiresAt).toEqual(new Date('2026-01-31T00:00:00Z'));
    expect(token.createdAt).toEqual(now);
    expect(token.updatedAt).toEqual(now);
  });

  it('rejects a nonsensical lifetime', () => {
    const outOfRange = expect.objectContaining({ code: 'GENERIC.ARGUMENT_OUT_OF_RANGE' });
    for (const expiresInDays of [0, -1, 1.5, 100_000]) {
      expect(() => issue({ expiresInDays }), `${expiresInDays} days`).toThrow(outOfRange);
    }
  });

  it('treats an empty organization list as unrestricted, and normalizes a restricted one', () => {
    expect(issue({ organizationIds: [] }).token.organizationIds).toBeNull();
    expect(issue().token.organizationIds).toBeNull();
    expect(
      issue({ organizationIds: [testId('org-b'), testId('org-a'), testId('org-b')] }).token
        .organizationIds,
    ).toEqual(['org-a', 'org-b']);
  });

  it('refuses to mint a token that grants nothing', () => {
    expect(() => issue({ scopes: [] })).toThrow(notProvided);
  });

  it('refuses to mint a token with no name or owner', () => {
    expect(() => issue({ name: '  ' })).toThrow(notProvided);
    expect(() => issue({ userId: testId('') })).toThrow(notProvided);
  });
});

describe('ApiTokenEntity usability', () => {
  it('counts a lifetime in elapsed days, over a clock change and a leap day alike', () => {
    const lasting = (days: number, from: string) =>
      issue({ expiresInDays: days, now: new Date(from) }).token.expiresAt?.toISOString();

    expect(lasting(1, '2026-03-28T12:00:00.000Z')).toBe('2026-03-29T12:00:00.000Z');
    expect(lasting(1, '2028-02-28T12:00:00.000Z')).toBe('2028-02-29T12:00:00.000Z');
    expect(lasting(3650, '2026-01-01T00:00:00.000Z')).toBe('2035-12-30T00:00:00.000Z');
  });

  it('is expired at the instant it expires, and not a millisecond before', () => {
    const { token } = issue({ expiresInDays: 1, now: new Date('2026-06-01T00:00:00.000Z') });

    expect(token.isExpired(new Date('2026-06-01T23:59:59.999Z'))).toBe(false);
    expect(token.isExpired(new Date('2026-06-02T00:00:00.000Z'))).toBe(true);
  });

  it('is due a last-used write once the granularity has passed, equality included', () => {
    const usedAt = new Date('2026-06-01T00:00:00.000Z');
    const later = (ms: number) => Time.fromDate(usedAt).add(Duration.milliseconds(ms)).toDate();

    expect(isLastUseStale(null, usedAt)).toBe(true);
    expect(isLastUseStale(usedAt, later(LAST_USED_GRANULARITY_MS - 1))).toBe(false);
    expect(isLastUseStale(usedAt, later(LAST_USED_GRANULARITY_MS))).toBe(true);
  });

  it('reports expiry once the deadline passes', () => {
    const now = new Date('2026-01-01T00:00:00Z');
    const { token } = issue({ expiresInDays: 1, now });

    expect(token.rejectionReason({ now: new Date('2026-01-01T23:59:00Z') })).toBeNull();
    expect(token.rejectionReason({ now: new Date('2026-01-02T00:00:00Z') })).toBe('expired');
  });

  it('raises one revoked event, naming the token and owner its cached session is dropped by, however often it is revoked', () => {
    const { token } = issue();
    token.revoke(new Date('2026-01-01T00:00:00Z'));
    token.revoke(new Date('2026-06-01T00:00:00Z'));

    expect(token.revokedAt).toEqual(new Date('2026-01-01T00:00:00Z'));
    expect(token.domainEvents).toHaveLength(1);
    expect(token.domainEvents[0]).toBeInstanceOf(ApiTokenRevokedDomainEvent);
    expect(token.domainEvents[0]).toMatchObject({
      aggregateId: token.id,
      userId: 'user-1',
      metadata: { timestamp: Date.parse('2026-01-01T00:00:00Z') },
    });
  });
});
