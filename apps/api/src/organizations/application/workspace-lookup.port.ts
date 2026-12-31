import type { OrganizationId, UserId } from '@oppenheimer/shared';

/**
 * What another module may ask about a workspace without seeing its tables.
 *
 * The workspace's slug, which is a path segment on every host
 * (`workspaces/<slug>/…`) and travels on `session.create`; whether a person is
 * still a member, which the attach socket re-checks at ticket redemption
 * because sixty seconds is long enough to have been removed, and an
 * automation run re-checks for its owner; which workspaces an account owns,
 * and which it alone owns, for account erasure; and who owns a workspace, for an ask from outside that
 * names only the workspace (a GitHub mention of a bot). None of them lets the
 * caller change anything.
 */
export interface WorkspaceLookupPort {
  /** The organization's slug, or `null` for an id that names no workspace. */
  slugOf(organizationId: OrganizationId): Promise<string | null>;
  isMember(organizationId: OrganizationId, userId: UserId): Promise<boolean>;
  /**
   * The workspaces `userId` owns — in the MVP, the one personal workspace
   * sign-up gave them.
   */
  ownedBy(userId: UserId): Promise<OrganizationId[]>;
  /**
   * Those no other account owns too: what deleting `userId` removes, with the
   * work in them. One with another owner is still theirs, and stays.
   */
  ownedOnlyBy(userId: UserId): Promise<OrganizationId[]>;
  /** The account that owns the workspace (its oldest owner), or `null` for none. */
  ownerOf(organizationId: OrganizationId): Promise<UserId | null>;
}
