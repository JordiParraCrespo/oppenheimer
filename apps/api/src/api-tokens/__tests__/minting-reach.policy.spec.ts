import { describe, expect, it } from 'vitest';
import { testId } from '../../__tests__/ids.spec-support';
import type { ScopeContext } from '../../auth/domain/scope-context.types';
import { mintingReachOf } from '../domain/minting-reach.policy';

const HOUR_FROM_NOW = new Date('2026-12-29T12:00:00Z');

describe('mintingReachOf', () => {
  it('sets no bound for a browser session, which carries no credential', () => {
    expect(mintingReachOf(null)).toBeUndefined();
    expect(mintingReachOf(undefined)).toBeUndefined();
  });

  // The credential's own expiry is not the bound: an OAuth access token is refreshed past it.
  it('takes the bounds its resolver stamped, and not its own expiry and allowlist', () => {
    const context: ScopeContext = {
      kind: 'oauth',
      credentialId: 'oauth-1',
      userId: testId('user-1'),
      owner: {
        id: testId('user-1'),
        email: 'owner@example.com',
        firstName: 'Ada',
        lastName: 'Lovelace',
        role: 'user',
        isActive: true,
        emailVerified: true,
      },
      scopes: ['tasks:read'],
      resourceScope: { organizationIds: [testId('org-1')] },
      expiresAt: HOUR_FROM_NOW,
      issuedAt: new Date('2026-12-29T11:00:00Z'),
      ipAllowlist: ['10.0.0.0/8'],
      mintingBounds: { expiresAt: null, ipAllowlist: null },
    };

    expect(mintingReachOf(context)).toEqual({
      scopes: ['tasks:read'],
      organizationIds: ['org-1'],
      expiresAt: null,
      ipAllowlist: null,
    });
  });
});
