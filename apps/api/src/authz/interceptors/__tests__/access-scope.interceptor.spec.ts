import { createMongoAbility } from '@casl/ability';
import { emptyScope } from '@oppenheimer/backend-authz';
import type { AppAbility, OrganizationId } from '@oppenheimer/shared';
import { of } from 'rxjs';
import { describe, expect, it } from 'vitest';
import { httpContext } from '../../../__tests__/http-context.spec-support';
import { testId } from '../../../__tests__/ids.spec-support';
import { scopeResolverFake } from '../../../__tests__/platform-fakes.spec-support';
import { apiTokenContext } from '../../../api-tokens/__tests__/credential-context.spec-support';
import { abilityFactoryFake } from '../../../roles/__tests__/roles-collaborators.spec-support';
import { AccessScopeInterceptor } from '../access-scope.interceptor';

/**
 * A platform admin reaches every organization when a request acts in none. A
 * credential of theirs kept to some organizations must not: what breaks this
 * hands a token for two organizations the rows of all of them.
 */

const A = testId<OrganizationId>('org-a');
const B = testId<OrganizationId>('org-b');
const user = { id: testId('admin-1'), role: 'superadmin' };
const pinnedTo = (organizationIds: OrganizationId[] | null) =>
  apiTokenContext({ resourceScope: { organizationIds } });

async function asked(request: object) {
  const scopes = scopeResolverFake({
    resolve: async ({ userId, organizationId }) => ({
      ...emptyScope(userId, A),
      organizationId,
    }),
  });
  const abilities = abilityFactoryFake({
    forRequest: async () => createMongoAbility<AppAbility>([{ action: 'manage', subject: 'all' }]),
    roleIdsForRequest: async () => [],
  });
  await new AccessScopeInterceptor(scopes, abilities).intercept(httpContext({ user, ...request }), {
    handle: () => of(null),
  });
  return scopes.resolve.mock.calls[0]?.[0];
}

describe('AccessScopeInterceptor', () => {
  it.each([
    ['a credential kept to several organizations, acting in none', pinnedTo([A, B]), null, false],
    ['the same credential on a route that names one of them', pinnedTo([A, B]), A, true],
    ['a credential kept to none', pinnedTo(null), null, true],
    ['a browser session', null, null, true],
  ])(
    'lets a platform admin past the tenant: %s',
    async (_who, scopeContext, organizationId, may) => {
      expect(await asked({ scopeContext, tenant: { organizationId } })).toMatchObject({
        organizationId,
        isPlatformAdmin: may,
        hasFullAccess: may,
      });
    },
  );

  it('takes no other role for a platform admin', async () => {
    expect(await asked({ user: { ...user, role: 'user' } })).toMatchObject({
      isPlatformAdmin: false,
    });
  });
});
