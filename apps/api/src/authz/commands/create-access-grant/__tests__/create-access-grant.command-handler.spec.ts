import { type AccessScope, emptyScope, ResourceRegistry } from '@oppenheimer/backend-authz';
import { describe, expect, it, vi } from 'vitest';
import { testId } from '../../../../__tests__/ids.spec-support';
import {
  accessGrantRepositoryFake,
  principalRepositoryFake,
} from '../../../__tests__/authz-ports.spec-support';
import { PrincipalResidencyChecker } from '../../../application/principal-residency.policy';
import { CreateAccessGrantCommand } from '../create-access-grant.command';
import { CreateAccessGrantCommandHandler } from '../create-access-grant.command-handler';

/**
 * Who may hand out access to a record, and to whom. The regressions: a granter
 * passing on what they do not hold, and a grant naming someone outside the
 * organization, which would bridge two tenants. Each refusal stores nothing.
 */
describe('CreateAccessGrantCommandHandler', () => {
  function wiring({ resident = true } = {}) {
    const registry = new ResourceRegistry();
    registry.registerAll([
      {
        subject: 'Project',
        label: 'Projects',
        group: 'control-plane',
        actions: [{ name: 'read' }],
        keys: { organization: 'organizationId', id: 'id' },
        scopes: ['organization', 'grant'],
      },
      {
        subject: 'Host',
        label: 'Hosts',
        group: 'control-plane',
        actions: [{ name: 'read' }],
        keys: { owner: 'ownerUserId', id: 'id' },
        scopes: ['own', 'grant'],
      },
    ]);
    const grants = accessGrantRepositoryFake({ insert: async () => undefined });
    const principals = principalRepositoryFake({ existsInOrganization: async () => resident });
    const handler = new CreateAccessGrantCommandHandler(
      grants,
      new PrincipalResidencyChecker(principals),
      registry,
    );
    const create = (
      scope: Partial<AccessScope>,
      props: Partial<ConstructorParameters<typeof CreateAccessGrantCommand>[0]> = {},
    ) =>
      handler.execute(
        new CreateAccessGrantCommand({
          scope: { ...emptyScope(testId('granter'), testId('org-1')), ...scope },
          principalType: 'user',
          principalId: 'colleague',
          resourceType: 'Project',
          resourceId: 'project-1',
          ...props,
        }),
      );
    return { create, grants, principals };
  }

  const holding = (subject: string, held: 'all' | string[]): Partial<AccessScope> => ({
    grants: new Map([[subject, held === 'all' ? 'all' : new Set(held)]]),
  });

  it('stores a grant of a record the granter holds, in their organization and name', async () => {
    const { create, grants, principals } = wiring();

    const id = await create(holding('Project', ['project-1']), {
      expiresAt: '2030-01-01T00:00:00.000Z',
    });

    expect(principals.existsInOrganization).toHaveBeenCalledWith('org-1', 'user', 'colleague');
    const [grant] = vi.mocked(grants.insert).mock.calls[0];
    expect(grant.id).toBe(id);
    expect(grant).toMatchObject({
      organizationId: 'org-1',
      principalType: 'user',
      principalId: 'colleague',
      resourceType: 'Project',
      resourceId: 'project-1',
      grantedBy: 'granter',
      expiresAt: new Date('2030-01-01T00:00:00.000Z'),
    });
  });

  it('stores a grant of every record for a granter who holds every one', async () => {
    const { create, grants } = wiring();

    await create(holding('Project', 'all'), { resourceId: undefined });

    expect(vi.mocked(grants.insert).mock.calls[0][0].isBlanket()).toBe(true);
  });

  it.each<[string, Partial<AccessScope>, { resourceType?: string; resourceId?: string | null }]>([
    ['a record they do not hold', holding('Project', ['project-2']), {}],
    ['every record while holding one', holding('Project', ['project-1']), { resourceId: null }],
    ['a person’s own record, full access or not', { bypass: true }, { resourceType: 'Host' }],
    ['a type nobody registered, full access or not', { bypass: true }, { resourceType: 'Projct' }],
  ])('refuses %s with GRANT_002', async (_what, scope, props) => {
    const { create, grants } = wiring();

    await expect(create(scope, props)).rejects.toMatchObject({ code: 'GRANT_002' });
    expect(grants.insert).not.toHaveBeenCalled();
  });

  it('refuses a principal outside the organization with GRANT_003', async () => {
    const { create, grants } = wiring({ resident: false });

    await expect(create({ bypass: true })).rejects.toMatchObject({ code: 'GRANT_003' });
    expect(grants.insert).not.toHaveBeenCalled();
  });

  it('refuses without an active organization, full access or not', async () => {
    const { create, grants } = wiring();

    await expect(create({ organizationId: null, bypass: true })).rejects.toMatchObject({
      code: 'TENANT_001',
    });
    expect(grants.insert).not.toHaveBeenCalled();
  });
});
