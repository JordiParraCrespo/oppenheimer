import type { HostId } from '@oppenheimer/shared';
import { describe, expect, it } from 'vitest';
import { testId } from '../../__tests__/ids.spec-support';
import { apiTokenContext } from '../../api-tokens/__tests__/credential-context.spec-support';
import { credentialIssuedAtOf, type ScopedRequest } from '../domain/scope-context.types';

const SIGNED_IN = new Date('2027-01-05T09:00:00.000Z');

/**
 * A minted token inherits this instant, and a password reset refuses every
 * credential older than itself: a wrong one lets a stolen token outlive the reset.
 */
describe('credentialIssuedAtOf', () => {
  const issuedAtOf = (request: Partial<ScopedRequest>) =>
    credentialIssuedAtOf({ headers: {}, ...request });

  it('is the credential’s own instant, whatever session it is bridged through', () => {
    const issuedAt = new Date('2026-12-01T00:00:00.000Z');
    expect(
      issuedAtOf({
        scopeContext: apiTokenContext({ issuedAt }),
        session: { createdAt: SIGNED_IN },
      }),
    ).toEqual(issuedAt);
  });

  it('is when a browser signed in, read from a row or from the cache’s text', () => {
    expect(issuedAtOf({ session: { createdAt: SIGNED_IN } })).toEqual(SIGNED_IN);
    expect(issuedAtOf({ session: { createdAt: SIGNED_IN.toISOString() } })).toEqual(SIGNED_IN);
  });

  it('is unknown for a host, and for a request with neither', () => {
    const host = {
      kind: 'host',
      credentialId: 'host-1',
      hostId: testId<HostId>('host-1'),
      scopes: [],
      resourceScope: { organizationIds: null },
      expiresAt: null,
      mintingBounds: { expiresAt: null, ipAllowlist: null },
    } as const;
    expect(issuedAtOf({ scopeContext: { ...host, scopes: [] } })).toBeNull();
    expect(issuedAtOf({ session: {} })).toBeNull();
    expect(issuedAtOf({})).toBeNull();
  });
});
