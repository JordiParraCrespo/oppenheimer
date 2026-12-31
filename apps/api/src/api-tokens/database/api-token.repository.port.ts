import type { RepositoryPort } from '@oppenheimer/backend-ddd';
import type { ApiTokenListState, OrganizationId, UserId } from '@oppenheimer/shared';
import type { Option } from 'oxide.ts';
import type { ListPage, ListPageRequest } from '../../config/list-page';
import type { ApiTokenEntity } from '../domain/api-token.entity';

/** What `insertWithinLimit` did with the token. */
export type InsertOutcome = 'inserted' | 'limit_reached';

/** Which tokens a page holds: those that authenticate at `now`, those that no longer do, or both. */
export interface ApiTokenListFilter {
  state?: ApiTokenListState;
  now: Date;
}

/**
 * Not `RepositoryPort`'s writes. A token is only ever inserted through
 * `insertWithinLimit`, so there is no unlimited path to it, and is kept once
 * revoked, so nothing deletes one. No `save`: a use is stamped on the row while
 * a request holds a copy, and saving that copy would put `lastUsedAt` back.
 */
export interface ApiTokenRepositoryPort
  extends Omit<RepositoryPort<ApiTokenEntity>, 'insert' | 'save' | 'delete'> {
  /** Look a token up by the SHA-256 digest of the presented secret. */
  findOneByHash(tokenHash: string): Promise<Option<ApiTokenEntity>>;

  /**
   * A user's tokens, newest first: every usable one (there are at most the
   * mint limit of them), and the latest `INACTIVE_TOKENS_LISTED` revoked or
   * expired ones. Revoking keeps the row, so those are the ones that pile up.
   */
  findByUserId(userId: UserId, now: Date): Promise<ApiTokenEntity[]>;

  /** One page of a user's tokens, newest first, none cut, and how many `filter` keeps in all. */
  findPageForUser(
    userId: UserId,
    filter: ApiTokenListFilter,
    page: ListPageRequest,
  ): Promise<ListPage<ApiTokenEntity>>;

  /**
   * Insert the token unless its owner already holds `limit` usable ones (not
   * revoked, not expired at `now`). The count and the insert are one step: two
   * requests near the limit cannot both see room and both insert. Resolves
   * which it did.
   */
  insertWithinLimit(token: ApiTokenEntity, limit: number, now: Date): Promise<InsertOutcome>;

  /**
   * Record a successful authentication without loading and saving the whole
   * aggregate, and without touching `updatedAt`. `lastUsedAt` has a minute's
   * granularity (`LAST_USED_GRANULARITY_MS`): a stamp less than that after the
   * stored one is a no-op, decided in the `WHERE`, so concurrent callers and
   * replicas write it at most once a minute.
   */
  touchLastUsedAt(id: string, at: Date): Promise<void>;

  /**
   * Revoke the token at `now`, in one transaction that stages its
   * `ApiTokenRevokedDomainEvent` and writes `revokedAt` alone. Resolves whether
   * this call revoked it: one already revoked keeps its first timestamp and
   * stages nothing.
   */
  revoke(id: string, now: Date): Promise<boolean>;

  /**
   * Revoke every token of `userId` that still authenticates at `now` and whose
   * chain began (`issuedAt`) at or before `issuedBefore`, in one transaction
   * that locks the rows and stages each token's `ApiTokenRevokedDomainEvent`.
   * That includes one minted after the cutoff by a credential issued before
   * it. Tokens whose chain began later are left alone, so a redelivered
   * request to revoke does not take a token the owner made since. Resolves
   * how many it revoked.
   */
  revokeIssuedBefore(userId: UserId, issuedBefore: Date, now: Date): Promise<number>;

  /**
   * Revoke, at `now`, every token of `userId` not yet revoked whose pin names
   * `organizationId`, in one transaction that stages each token's `ApiTokenRevokedDomainEvent`.
   * Resolves the ids it revoked; none on a second call.
   */
  revokePinnedTo(userId: UserId, organizationId: OrganizationId, now: Date): Promise<string[]>;

  /** The same for every account's tokens: the organization itself is gone. */
  revokeAllPinnedTo(organizationId: OrganizationId, now: Date): Promise<string[]>;
}
