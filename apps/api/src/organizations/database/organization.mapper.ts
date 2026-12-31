import type { OrganizationId, UserId } from '@oppenheimer/shared';
import type { Invitation } from '../domain/invitation.types';
import type { Membership, MembershipUser } from '../domain/membership.types';
import type { Organization, Workspace, WorkspaceMember } from '../domain/organization.types';
import { organizationMetadataOf } from '../domain/organization-metadata.policy';
import type { InvitationOrmEntity } from './invitation.orm-entity';
import type { OrganizationOrmEntity } from './organization.orm-entity';
import type { TeamOrmEntity } from './team.orm-entity';
import type { TeamMemberOrmEntity } from './team-member.orm-entity';

/** One row of the member ⋈ user read, as `MemberRepository` aliases it. */
export interface MembershipRow {
  id: string;
  organizationId: OrganizationId;
  userId: UserId;
  role: string;
  createdAt: Date;
  userName: string;
  userEmail: string;
  userImage: string | null;
  userFirstName: string;
  userLastName: string;
  userIsActive: boolean;
  userEmailVerified: boolean;
}

/**
 * Rows of Better Auth's organization tables, read straight from Postgres, as
 * this module's read models. Better Auth writes them, so nothing maps back.
 */
export class OrganizationMapper {
  static toOrganization(row: OrganizationOrmEntity): Organization {
    return {
      id: row.id,
      name: row.name,
      slug: row.slug,
      logo: row.logo,
      metadata: row.metadata === null ? null : organizationMetadataOf(row.metadata),
      createdAt: row.createdAt,
    };
  }

  static toWorkspace(row: TeamOrmEntity): Workspace {
    return {
      id: row.id,
      name: row.name,
      organizationId: row.organizationId,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    };
  }

  static toWorkspaceMember(row: TeamMemberOrmEntity): WorkspaceMember {
    return { id: row.id, teamId: row.teamId, userId: row.userId, createdAt: row.createdAt };
  }

  static toInvitation(row: InvitationOrmEntity): Invitation {
    return {
      id: row.id,
      organizationId: row.organizationId,
      email: row.email,
      role: row.role,
      status: row.status,
      teamId: row.teamId,
      inviterId: row.inviterId,
      expiresAt: row.expiresAt,
      createdAt: row.createdAt,
    };
  }

  static toMembership(row: MembershipRow): Membership {
    return {
      id: row.id,
      organizationId: row.organizationId,
      userId: row.userId,
      role: row.role,
      createdAt: row.createdAt,
      user: {
        id: row.userId,
        name: row.userName,
        email: row.userEmail,
        image: row.userImage,
        firstName: row.userFirstName,
        lastName: row.userLastName,
        isActive: row.userIsActive,
        emailVerified: row.userEmailVerified,
      },
    };
  }

  static toMembershipUser(user: {
    id: string;
    name: string;
    email: string;
    image: string | null;
    firstName: string;
    lastName: string;
    isActive: boolean;
    emailVerified: boolean;
  }): MembershipUser {
    return {
      id: user.id,
      name: user.name,
      email: user.email,
      image: user.image,
      firstName: user.firstName,
      lastName: user.lastName,
      isActive: user.isActive,
      emailVerified: user.emailVerified,
    };
  }
}
