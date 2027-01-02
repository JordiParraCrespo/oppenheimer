import { testId } from '../../__tests__/ids.spec-support';
import type { UserCredentialContext } from '../../auth/domain/scope-context.types';

/** An API token of `user-1`, as the auth kernel puts it on a request. */
export function apiTokenContext(
  overrides: Partial<UserCredentialContext> = {},
): UserCredentialContext {
  return {
    kind: 'api-token',
    credentialId: 'token-1',
    userId: testId('user-1'),
    owner: {
      id: testId('user-1'),
      email: 'ada@example.com',
      firstName: 'Ada',
      lastName: 'Lovelace',
      role: 'user',
      isActive: true,
      emailVerified: true,
    },
    scopes: ['hosts:read'],
    resourceScope: { organizationIds: [testId('org-1')] },
    expiresAt: new Date('2027-03-01T00:00:00.000Z'),
    issuedAt: new Date('2027-01-01T00:00:00.000Z'),
    mintingBounds: { expiresAt: null, ipAllowlist: null },
    ...overrides,
  };
}
