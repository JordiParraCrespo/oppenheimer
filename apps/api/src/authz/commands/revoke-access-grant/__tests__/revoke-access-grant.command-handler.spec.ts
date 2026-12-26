import { emptyScope } from '@oppenheimer/backend-authz';
import { None, Some } from 'oxide.ts';
import { describe, expect, it } from 'vitest';
import { accessGrantRepositoryFake } from '../../../__tests__/authz-ports.spec-support';
import { AccessGrantEntity } from '../../../domain/access-grant.entity';
import { RevokeAccessGrantCommand } from '../revoke-access-grant.command';
import { RevokeAccessGrantCommandHandler } from '../revoke-access-grant.command-handler';

/**
 * Taking a grant back. It is looked up in the caller's organization, so the id
 * of another tenant's grant is not found rather than revoked; that the lookup
 * and the delete keep to it in SQL is `access-grants.integration.spec.ts`.
 */
describe('RevokeAccessGrantCommandHandler', () => {
  const grant = AccessGrantEntity.issue({
    organizationId: 'org-1',
    principalType: 'user',
    principalId: 'colleague',
    resourceType: 'Project',
    resourceId: 'project-1',
    grantedBy: 'granter',
  });

  const revoke = (
    grants: ReturnType<typeof accessGrantRepositoryFake>,
    organizationId: string | null = 'org-1',
  ) =>
    new RevokeAccessGrantCommandHandler(grants).execute(
      new RevokeAccessGrantCommand({
        scope: emptyScope('granter', organizationId),
        grantId: grant.id,
      }),
    );

  it('deletes the grant it found in the caller’s organization', async () => {
    const grants = accessGrantRepositoryFake({
      findOneInOrganization: async () => Some(grant),
      delete: async () => true,
    });

    await revoke(grants);

    expect(grants.findOneInOrganization).toHaveBeenCalledWith('org-1', grant.id);
    expect(grants.delete).toHaveBeenCalledWith(grant);
  });

  it('answers GRANT_001 and deletes nothing when the organization has no such grant', async () => {
    const grants = accessGrantRepositoryFake({ findOneInOrganization: async () => None });

    await expect(revoke(grants)).rejects.toMatchObject({ code: 'GRANT_001' });
    expect(grants.delete).not.toHaveBeenCalled();
  });

  it('refuses without an active organization, before looking', async () => {
    const grants = accessGrantRepositoryFake();

    await expect(revoke(grants, null)).rejects.toMatchObject({ code: 'TENANT_001' });
    expect(grants.findOneInOrganization).not.toHaveBeenCalled();
  });
});
