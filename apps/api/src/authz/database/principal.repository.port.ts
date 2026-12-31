import type { OrganizationId, UserId } from '@oppenheimer/shared';
import type { AccessGrantPrincipalType } from '../domain/access-grant.entity';

/**
 * Who a grant can be addressed to, read from the tables `organizations/` and
 * `roles/` own. Both reads name the organization: a principal of another tenant
 * must neither match a grant nor receive one.
 */
export interface PrincipalRepositoryPort {
  /** The teams the user belongs to in this organization, read fresh every time. */
  findTeamIdsForUser(userId: UserId, organizationId: OrganizationId): Promise<string[]>;
  /** A member or team of the organization, or a role it owns or shares with every other. */
  existsInOrganization(
    organizationId: OrganizationId,
    principalType: AccessGrantPrincipalType,
    principalId: string,
  ): Promise<boolean>;
}
