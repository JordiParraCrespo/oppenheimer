import { type Scope, toResourceScope } from '@oppenheimer/shared';
import { testId } from '../../__tests__/ids.spec-support';
import type { ScopeContext } from '../../auth/domain/scope-context.types';

/** An API token of a person, holding only `scopes`. */
export const credentialWith = (...scopes: Scope[]): ScopeContext => ({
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
  scopes,
  resourceScope: toResourceScope(null),
  expiresAt: null,
  issuedAt: new Date(0),
  mintingBounds: { expiresAt: null, ipAllowlist: null },
});
