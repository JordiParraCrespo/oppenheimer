import type { IncomingHttpHeaders } from 'node:http';
import type {
  AddMemberDto,
  OrganizationId,
  UpdateOrganizationDto,
  UserId,
} from '@oppenheimer/shared';
import type {
  FullOrganizationResponseDto,
  MemberResponseDto,
  OrganizationResponseDto,
} from '../dtos/organization.response.dto';

export interface NewOrganization {
  name: string;
  slug: string;
  logo?: string;
}

/** An organization and a membership the provider wrote, their ids typed for what acts on them next. */
export type RosterOrganization = OrganizationResponseDto & { id: OrganizationId };
export type RosterMember = MemberResponseDto & { userId: UserId; organizationId: OrganizationId };

/**
 * What the organization and membership use cases need from the identity
 * provider, which owns the `organization` and `member` tables and enforces its
 * own owner/admin/member rules. Every method takes the incoming request's
 * headers, because the provider decides what the caller may do from them.
 *
 * The members these return carry only what the provider's rows hold; the
 * account behind each one, and the members list itself, are read from Postgres
 * (`MemberRepositoryPort`).
 */
export interface OrganizationAuthPort {
  create(headers: IncomingHttpHeaders, input: NewOrganization): Promise<RosterOrganization>;
  update(
    headers: IncomingHttpHeaders,
    organizationId: OrganizationId,
    data: UpdateOrganizationDto,
  ): Promise<OrganizationResponseDto>;
  delete(
    headers: IncomingHttpHeaders,
    organizationId: OrganizationId,
  ): Promise<OrganizationResponseDto>;
  /** Select the session's organization; `null` when the provider cleared it. */
  setActive(
    headers: IncomingHttpHeaders,
    organizationId: OrganizationId,
  ): Promise<OrganizationResponseDto | null>;
  /** The organizations the caller belongs to, in the provider's order. */
  list(headers: IncomingHttpHeaders): Promise<RosterOrganization[]>;
  /** With its members, invitations and teams; `null` when there is none. */
  getFull(
    headers: IncomingHttpHeaders,
    organizationId: OrganizationId,
  ): Promise<FullOrganizationResponseDto | null>;
  isSlugAvailable(headers: IncomingHttpHeaders, slug: string): Promise<boolean>;

  addMember(
    headers: IncomingHttpHeaders,
    organizationId: OrganizationId,
    input: AddMemberDto,
  ): Promise<RosterMember>;
  removeMember(
    headers: IncomingHttpHeaders,
    organizationId: OrganizationId,
    memberIdOrEmail: string,
  ): Promise<RosterMember>;
  updateMemberRole(
    headers: IncomingHttpHeaders,
    organizationId: OrganizationId,
    memberId: string,
    role: string,
  ): Promise<RosterMember>;
  /** The caller's own membership, ended; the provider refuses the last owner. */
  leave(headers: IncomingHttpHeaders, organizationId: OrganizationId): Promise<RosterMember>;
}
