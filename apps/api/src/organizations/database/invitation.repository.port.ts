import type { OrganizationId } from '@oppenheimer/shared';
import type { Option } from 'oxide.ts';
import type { ListPage, ListPageRequest } from '../../config/list-page';
import type { Invitation } from '../domain/invitation.types';

/**
 * Whose invitations to read, by their address in any case, and the
 * organizations their credential is pinned to; null when it is not.
 */
export interface InvitationReader {
  email: string;
  allowed: readonly string[] | null;
}

/**
 * Reads Better Auth's `invitation` table. Invitations are issued and answered
 * through Better Auth's API, which owns the table; the writes here undo an
 * answer Better Auth has no way to take back.
 */
export interface InvitationRepositoryPort {
  findOneById(invitationId: string): Promise<Option<Invitation>>;

  /** One page of an organization's pending invitations, newest first, and how many there are in all. */
  findPendingForOrganization(
    organizationId: OrganizationId,
    page: ListPageRequest,
  ): Promise<ListPage<Invitation>>;

  /** One page of the pending invitations addressed to the reader, newest first. */
  findPendingForEmail(
    reader: InvitationReader,
    page: ListPageRequest,
  ): Promise<ListPage<Invitation>>;

  /**
   * Put an accepted invitation back to `pending`, so it can be accepted again.
   * For an acceptance whose membership was left again because its role could
   * not be granted: Better Auth only accepts a pending invitation, and without
   * this a passing failure would use the invitation up.
   */
  reopen(invitationId: string): Promise<void>;

  /**
   * Put a reopened invitation back to `accepted`: for when the membership it
   * was reopened to make way for could not be left after all, so the
   * invitation and its membership agree again.
   */
  markAccepted(invitationId: string): Promise<void>;
}
