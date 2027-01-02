import { ResourceRegistry } from '@oppenheimer/backend-authz';
import {
  defineAbilitiesFromPermissions,
  type PermissionDefinition,
  SYSTEM_ROLE_PERMISSIONS,
} from '@oppenheimer/shared';
import { describe, expect, it } from 'vitest';
import { testId } from '../../../../__tests__/ids.spec-support';
import { abilityFactoryFake } from '../../../../roles/__tests__/roles-collaborators.spec-support';
import { FindAuthzCatalogQuery } from '../find-catalog.query';
import { FindAuthzCatalogQueryHandler } from '../find-catalog.query-handler';

/**
 * What the catalog offers a caller to grant. The regression: offering a rule
 * the role write then refuses, because the caller holds it only for their own
 * organization or not at all.
 */
describe('FindAuthzCatalogQueryHandler', () => {
  async function catalogFor(held: PermissionDefinition[]) {
    const registry = new ResourceRegistry();
    registry.register({
      subject: 'Project',
      label: 'Projects',
      group: 'control-plane',
      actions: [{ name: 'read' }, { name: 'delete' }],
      keys: { organization: 'organizationId', id: 'id' },
      scopes: ['organization'],
    });
    const abilities = abilityFactoryFake({
      createForUser: async (user, { organizationId } = {}) =>
        defineAbilitiesFromPermissions(held, { user, activeOrganizationId: organizationId }),
    });
    const catalog = await new FindAuthzCatalogQueryHandler(registry, abilities).execute(
      new FindAuthzCatalogQuery({
        userId: testId('user-1'),
        role: 'user',
        organizationId: testId('org-1'),
      }),
    );
    expect(abilities.createForUser).toHaveBeenCalledWith(
      { id: 'user-1', role: 'user' },
      { organizationId: 'org-1' },
    );
    return catalog;
  }

  it('lists every declared resource, and only the rules the caller holds outright', async () => {
    const catalog = await catalogFor([{ action: 'read', subject: 'Project' }]);

    expect(catalog.groups).toMatchObject([
      { group: 'control-plane', resources: [{ subject: 'Project' }] },
    ]);
    expect(catalog.grantable).toEqual([{ action: 'read', subject: 'Project' }]);
  });

  it('offers nothing unconditioned to a workspace owner', async () => {
    const { grantable } = await catalogFor(SYSTEM_ROLE_PERMISSIONS.owner);

    expect(grantable).toEqual([]);
  });
});
