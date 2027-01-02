import { Inject, Injectable } from '@nestjs/common';
import { isOrganizationAllowed, type ResourceScope } from '@oppenheimer/shared';
import type { InvitationRepositoryPort } from '../database/invitation.repository.port';
import type { OrganizationRepositoryPort } from '../database/organization.repository.port';
import {
  OrganizationInvitationNotFoundError,
  OrganizationTeamNotFoundError,
} from '../infrastructure/organization-error.util';
import { INVITATION_REPOSITORY, ORGANIZATION_REPOSITORY } from '../organizations.di-tokens';

/**
 * Holds a credential pinned to some organizations to them, on the routes that
 * name a workspace or an invitation alone. Such a route names no organization,
 * so `ScopesGuard` has none to compare, and Better Auth, which finds the
 * organization by itself, knows the person and not their credential. One
 * outside the pin is "not found", the same as one that is not there. A
 * credential with no pin, a browser session included, costs no read: Better
 * Auth decides what the person may do.
 */
@Injectable()
export class CredentialReachPolicy {
  constructor(
    @Inject(ORGANIZATION_REPOSITORY)
    private readonly organizations: OrganizationRepositoryPort,
    @Inject(INVITATION_REPOSITORY)
    private readonly invitations: InvitationRepositoryPort,
  ) {}

  async requireWorkspace(scope: ResourceScope | undefined, workspaceId: string): Promise<void> {
    if (!scope?.organizationIds) return;
    const found = await this.organizations.findWorkspace(workspaceId);
    if (found.isNone() || !isOrganizationAllowed(scope, found.unwrap().organizationId)) {
      throw new OrganizationTeamNotFoundError();
    }
  }

  async requireInvitation(scope: ResourceScope | undefined, invitationId: string): Promise<void> {
    if (!scope?.organizationIds) return;
    const found = await this.invitations.findOneById(invitationId);
    if (found.isNone() || !isOrganizationAllowed(scope, found.unwrap().organizationId)) {
      throw new OrganizationInvitationNotFoundError();
    }
  }
}
