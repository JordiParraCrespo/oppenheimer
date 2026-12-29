import { type Scope, toResourceScope } from '@oppenheimer/shared';
import type { ScopeContext } from '../../auth/domain/scope-context.types';

/** An API token of a person, holding only `scopes`. */
export const credentialWith = (...scopes: Scope[]): ScopeContext => ({
  kind: 'api-token',
  credentialId: 'token-1',
  userId: 'user-1',
  owner: {
    id: 'user-1',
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
