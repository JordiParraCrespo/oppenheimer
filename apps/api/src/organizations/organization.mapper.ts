import {
  asArray,
  asRecord,
  betterAuthFields,
  unwrap,
} from '../auth/infrastructure/better-auth.util';
import type { ListPage } from '../config/list-page';
import { toListPageResponse } from '../config/list-page.dto';
import {
  invitationCursor,
  organizationCursor,
  workspaceCursor,
} from './application/organization-list-cursor.policy';
import type { Invitation } from './domain/invitation.types';
import type { Membership, MembershipUser } from './domain/membership.types';
import type { Organization, Workspace } from './domain/organization.types';
import type {
  FullOrganizationResponseDto,
  InvitationPageResponseDto,
  InvitationResponseDto,
  MemberResponseDto,
  MemberUserResponseDto,
  OrganizationPageResponseDto,
  OrganizationResponseDto,
} from './dtos/organization.response.dto';
import type {
  WorkspaceMemberResponseDto,
  WorkspacePageResponseDto,
  WorkspaceResponseDto,
} from './dtos/workspace.response.dto';
import type { AcceptedInvitation } from './infrastructure/invitation-auth.port';
import { OrganizationUpstreamFailedError } from './infrastructure/organization-error.util';

const fields = betterAuthFields((cause) => new OrganizationUpstreamFailedError({ cause }));

/** One row of the member ⋈ user read, as `MemberRepository` aliases it. */
export interface MembershipRow {
  id: string;
  organizationId: string;
  userId: string;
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

function parseMetadata(value: unknown): Record<string, unknown> | null {
  if (value == null) return null;
  if (typeof value === 'string') {
    try {
      return JSON.parse(value) as Record<string, unknown>;
    } catch {
      return null;
    }
  }
  return asRecord(value);
}

/**
 * Maps what the Better Auth organization plugin returns, and rows of its
 * tables read straight from Postgres, onto this module's read models and
 * DTOs.
 */
export class OrganizationMapper {
  static toOrganization(input: unknown): OrganizationResponseDto {
    const o = asRecord(input);
    return {
      id: fields.id(o, 'id'),
      name: fields.text(o, 'name'),
      slug: fields.text(o, 'slug'),
      logo: (o.logo as string | null) ?? null,
      metadata: parseMetadata(o.metadata),
      createdAt: fields.date(o, 'createdAt'),
    };
  }

  static toOrganizations(input: unknown): OrganizationResponseDto[] {
    return asArray(input).map(OrganizationMapper.toOrganization);
  }

  static toFullOrganization(input: unknown): FullOrganizationResponseDto {
    const o = asRecord(input);
    return {
      ...OrganizationMapper.toOrganization(o),
      members: asArray(o.members).map(OrganizationMapper.toMember),
      invitations: asArray(o.invitations).map(OrganizationMapper.toInvitation),
      teams: asArray(o.teams).map(asRecord),
    };
  }

  static toMember(input: unknown): MemberResponseDto {
    const m = asRecord(input);
    return {
      id: fields.id(m, 'id'),
      organizationId: fields.id(m, 'organizationId'),
      userId: fields.id(m, 'userId'),
      role: fields.text(m, 'role'),
      createdAt: fields.date(m, 'createdAt'),
      user: m.user ? OrganizationMapper.toMemberUser(m.user) : null,
    };
  }

  static toMemberUser(input: unknown): MemberUserResponseDto {
    const user = asRecord(input);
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

  static toMembership(row: MembershipRow): Membership {
    return {
      id: row.id,
      organizationId: row.organizationId,
      userId: row.userId,
      role: row.role,
      createdAt: fields.date(asRecord(row), 'createdAt'),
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

  /**
   * Put the account behind each membership on it. Better Auth's member rows
   * carry a thin `user`, when they carry one at all; the members list shows
   * the account as the users table has it.
   */
  static withAccounts(
    members: MemberResponseDto[],
    accounts: MembershipUser[],
  ): MemberResponseDto[] {
    const byId = new Map(accounts.map((account) => [account.id, account]));
    return members.map((member) => ({ ...member, user: byId.get(member.userId) ?? member.user }));
  }

  static toInvitation(input: unknown): InvitationResponseDto {
    const i = asRecord(input);
    return {
      id: fields.id(i, 'id'),
      organizationId: fields.id(i, 'organizationId'),
      email: fields.text(i, 'email'),
      role: (i.role as string | null) ?? null,
      status: fields.text(i, 'status'),
      teamId: fields.idOrNull(i, 'teamId'),
      inviterId: fields.id(i, 'inviterId'),
      expiresAt: fields.date(i, 'expiresAt'),
      createdAt: fields.date(i, 'createdAt'),
    };
  }

  /** What an acceptance answers, `{ invitation, member }`: the member is the account it admitted. */
  static toAcceptedInvitation(input: unknown): AcceptedInvitation {
    return {
      invitation: OrganizationMapper.toInvitation(unwrap(input, 'invitation')),
      userId: fields.id(asRecord(unwrap(input, 'member')), 'userId'),
    };
  }

  static toInvitations(input: unknown): InvitationResponseDto[] {
    return asArray(input).map(OrganizationMapper.toInvitation);
  }

  /**
   * The pending subset of an invitation list. Better Auth cancels an invitation
   * by flipping its status to `canceled` rather than deleting it, and returns
   * every status from `listInvitations` — so the "pending invitations" endpoints
   * must drop anything already resolved, or a cancelled invite keeps coming back.
   */
  static toPendingInvitations(input: unknown): InvitationResponseDto[] {
    return OrganizationMapper.toInvitations(input).filter(
      (invitation) => invitation.status === 'pending',
    );
  }

  static toWorkspace(input: unknown): WorkspaceResponseDto {
    const t = asRecord(input);
    return {
      id: fields.id(t, 'id'),
      name: fields.text(t, 'name'),
      organizationId: fields.id(t, 'organizationId'),
      createdAt: fields.date(t, 'createdAt'),
      updatedAt: fields.dateOrNull(t, 'updatedAt'),
    };
  }

  static toWorkspaces(input: unknown): WorkspaceResponseDto[] {
    return asArray(input).map(OrganizationMapper.toWorkspace);
  }

  static toWorkspaceMember(input: unknown): WorkspaceMemberResponseDto {
    const tm = asRecord(input);
    return {
      id: fields.id(tm, 'id'),
      teamId: fields.id(tm, 'teamId'),
      userId: fields.id(tm, 'userId'),
      createdAt: fields.date(tm, 'createdAt'),
    };
  }

  static toWorkspaceMembers(input: unknown): WorkspaceMemberResponseDto[] {
    return asArray(input).map(OrganizationMapper.toWorkspaceMember);
  }

  static toInvitationPage(page: ListPage<Invitation>, limit: number): InvitationPageResponseDto {
    return toListPageResponse(page, limit, invitationCursor.encode, (row) =>
      OrganizationMapper.toInvitation(row),
    );
  }

  static toWorkspacePage(page: ListPage<Workspace>, limit: number): WorkspacePageResponseDto {
    return toListPageResponse(page, limit, workspaceCursor.encode, (row) =>
      OrganizationMapper.toWorkspace(row),
    );
  }

  static toOrganizationPage(
    page: ListPage<Organization>,
    limit: number,
    activeOrganizationId: string | null,
  ): OrganizationPageResponseDto {
    const { data, meta } = toListPageResponse(
      page,
      limit,
      organizationCursor.encode,
      OrganizationMapper.toOrganization,
    );
    return { data, meta: { ...meta, activeOrganizationId } };
  }
}
