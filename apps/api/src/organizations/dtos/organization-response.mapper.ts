import type { OrganizationId } from '@oppenheimer/shared';
import type { ListPage } from '../../config/list-page';
import { toListPageResponse } from '../../config/list-page.dto';
import {
  invitationCursor,
  organizationCursor,
  workspaceCursor,
} from '../application/organization-list-cursor.policy';
import type { Invitation } from '../domain/invitation.types';
import type { Membership, MembershipUser } from '../domain/membership.types';
import type { Organization, Workspace } from '../domain/organization.types';
import type {
  InvitationPageResponseDto,
  InvitationResponseDto,
  MemberResponseDto,
  OrganizationPageResponseDto,
  OrganizationResponseDto,
} from './organization.response.dto';
import type { WorkspacePageResponseDto, WorkspaceResponseDto } from './workspace.response.dto';

/** This module's read models as its routes answer them, a page at a time. */
export class OrganizationResponseMapper {
  static toOrganization(organization: Organization): OrganizationResponseDto {
    return {
      id: organization.id,
      name: organization.name,
      slug: organization.slug,
      logo: organization.logo,
      metadata: organization.metadata,
      createdAt: organization.createdAt.toISOString(),
    };
  }

  static toInvitation(invitation: Invitation): InvitationResponseDto {
    return {
      id: invitation.id,
      organizationId: invitation.organizationId,
      email: invitation.email,
      role: invitation.role,
      status: invitation.status,
      teamId: invitation.teamId,
      inviterId: invitation.inviterId,
      expiresAt: invitation.expiresAt.toISOString(),
      createdAt: invitation.createdAt.toISOString(),
    };
  }

  static toMember(membership: Membership): MemberResponseDto {
    return { ...membership, createdAt: membership.createdAt.toISOString() };
  }

  static toWorkspace(workspace: Workspace): WorkspaceResponseDto {
    return {
      id: workspace.id,
      name: workspace.name,
      organizationId: workspace.organizationId,
      createdAt: workspace.createdAt.toISOString(),
      updatedAt: workspace.updatedAt?.toISOString() ?? null,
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

  static toInvitationPage(page: ListPage<Invitation>, limit: number): InvitationPageResponseDto {
    return toListPageResponse(page, limit, invitationCursor.encode, (row) =>
      OrganizationResponseMapper.toInvitation(row),
    );
  }

  static toWorkspacePage(page: ListPage<Workspace>, limit: number): WorkspacePageResponseDto {
    return toListPageResponse(page, limit, workspaceCursor.encode, (row) =>
      OrganizationResponseMapper.toWorkspace(row),
    );
  }

  static toOrganizationPage(
    page: ListPage<Organization>,
    limit: number,
    activeOrganizationId: OrganizationId | null,
  ): OrganizationPageResponseDto {
    const { data, meta } = toListPageResponse(
      page,
      limit,
      organizationCursor.encode,
      OrganizationResponseMapper.toOrganization,
    );
    return { data, meta: { ...meta, activeOrganizationId } };
  }
}
