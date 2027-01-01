import { listOf, recordOf } from '@oppenheimer/shared/json';
import { betterAuthFields, unwrap } from '../../auth/infrastructure/better-auth.util';
import type { Invitation } from '../domain/invitation.types';
import { organizationMetadataOf } from '../domain/organization-metadata.policy';
import type {
  FullOrganizationResponseDto,
  MemberUserResponseDto,
} from '../dtos/organization.response.dto';
import { OrganizationResponseMapper } from '../dtos/organization-response.mapper';
import type { WorkspaceMemberResponseDto } from '../dtos/workspace.response.dto';
import type { AcceptedInvitation, RosterInvitation } from './invitation-auth.port';
import type { RosterMember, RosterOrganization } from './organization-auth.port';
import { OrganizationUpstreamFailedError } from './organization-error.util';
import type { RosterWorkspace } from './workspace-auth.port';

const fields = betterAuthFields((cause) => new OrganizationUpstreamFailedError({ cause }));

function parseMetadata(value: unknown): Record<string, unknown> | null {
  if (value == null) return null;
  if (typeof value === 'string') return organizationMetadataOf(value);
  return recordOf(value);
}

/**
 * What the Better Auth organization plugin answers, narrowed once onto this
 * module's DTOs. A row of its tables read straight from Postgres is
 * `OrganizationMapper`'s, in `database/`.
 */
export class OrganizationAuthMapper {
  static toOrganization(input: unknown): RosterOrganization {
    const o = recordOf(input);
    return {
      id: fields.organizationId(o, 'id'),
      name: fields.text(o, 'name'),
      slug: fields.text(o, 'slug'),
      logo: (o.logo as string | null) ?? null,
      metadata: parseMetadata(o.metadata),
      createdAt: fields.date(o, 'createdAt').toISOString(),
    };
  }

  static toOrganizations(input: unknown): RosterOrganization[] {
    return listOf(input).map(OrganizationAuthMapper.toOrganization);
  }

  static toFullOrganization(input: unknown): FullOrganizationResponseDto {
    const o = recordOf(input);
    return {
      ...OrganizationAuthMapper.toOrganization(o),
      members: listOf(o.members).map(OrganizationAuthMapper.toMember),
      invitations: listOf(o.invitations).map(OrganizationAuthMapper.toInvitation),
      teams: listOf(o.teams).map(recordOf),
    };
  }

  static toMember(input: unknown): RosterMember {
    const m = recordOf(input);
    return {
      id: fields.id(m, 'id'),
      organizationId: fields.organizationId(m, 'organizationId'),
      userId: fields.userId(m, 'userId'),
      role: fields.text(m, 'role'),
      createdAt: fields.date(m, 'createdAt').toISOString(),
      user: m.user ? OrganizationAuthMapper.toMemberUser(m.user) : null,
    };
  }

  static toMemberUser(input: unknown): MemberUserResponseDto {
    const user = recordOf(input);
    return {
      id: fields.id(user, 'id'),
      name: String(user.name ?? ''),
      email: String(user.email ?? ''),
      image: (user.image as string | null) ?? null,
      firstName: String(user.firstName ?? ''),
      lastName: String(user.lastName ?? ''),
      isActive: user.isActive !== false,
      emailVerified: user.emailVerified === true,
    };
  }

  static toInvitation(input: unknown): RosterInvitation {
    const invitation = OrganizationAuthMapper.toInvitationRecord(input);
    return {
      ...OrganizationResponseMapper.toInvitation(invitation),
      organizationId: invitation.organizationId,
    };
  }

  static toInvitationRecord(input: unknown): Invitation {
    const i = recordOf(input);
    return {
      id: fields.id(i, 'id'),
      organizationId: fields.organizationId(i, 'organizationId'),
      email: fields.text(i, 'email'),
      role: (i.role as string | null) ?? null,
      status: fields.text(i, 'status'),
      teamId: fields.idOrNull(i, 'teamId'),
      inviterId: fields.userId(i, 'inviterId'),
      expiresAt: fields.date(i, 'expiresAt'),
      createdAt: fields.date(i, 'createdAt'),
    };
  }

  /** What an acceptance answers, `{ invitation, member }`: the member is the account it admitted. */
  static toAcceptedInvitation(input: unknown): AcceptedInvitation {
    return {
      invitation: OrganizationAuthMapper.toInvitationRecord(unwrap(input, 'invitation')),
      userId: fields.userId(recordOf(unwrap(input, 'member')), 'userId'),
    };
  }

  static toInvitations(input: unknown): RosterInvitation[] {
    return listOf(input).map(OrganizationAuthMapper.toInvitation);
  }

  /**
   * The pending subset of an invitation list. Better Auth cancels an invitation
   * by flipping its status to `canceled` rather than deleting it, and returns
   * every status from `listInvitations` — so the "pending invitations" endpoints
   * must drop anything already resolved, or a cancelled invite keeps coming back.
   */
  static toPendingInvitations(input: unknown): RosterInvitation[] {
    return OrganizationAuthMapper.toInvitations(input).filter(
      (invitation) => invitation.status === 'pending',
    );
  }

  static toWorkspace(input: unknown): RosterWorkspace {
    const t = recordOf(input);
    return {
      id: fields.id(t, 'id'),
      name: fields.text(t, 'name'),
      organizationId: fields.organizationId(t, 'organizationId'),
      createdAt: fields.date(t, 'createdAt').toISOString(),
      updatedAt: fields.dateOrNull(t, 'updatedAt')?.toISOString() ?? null,
    };
  }

  static toWorkspaces(input: unknown): RosterWorkspace[] {
    return listOf(input).map(OrganizationAuthMapper.toWorkspace);
  }

  static toWorkspaceMember(input: unknown): WorkspaceMemberResponseDto {
    const tm = recordOf(input);
    return {
      id: fields.id(tm, 'id'),
      teamId: fields.id(tm, 'teamId'),
      userId: fields.id(tm, 'userId'),
      createdAt: fields.date(tm, 'createdAt').toISOString(),
    };
  }

  static toWorkspaceMembers(input: unknown): WorkspaceMemberResponseDto[] {
    return listOf(input).map(OrganizationAuthMapper.toWorkspaceMember);
  }
}
