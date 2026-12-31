import type { AccessScope } from '@oppenheimer/backend-authz';
import type { OrganizationId, UserId } from '@oppenheimer/shared';
import type { RepositoryAddress } from '../../github/domain/repository-address.types';

/**
 * A repository a person watches: by the installation that reaches it, or
 * through their own tokens, whichever token reads it. A row is a watch.
 */
export type RepositoryWatch = RepositoryAddress;

/** Who reads a repository for a workspace's sync, and how: a watch of theirs. */
export interface RepositoryReader {
  userId: UserId;
  address: RepositoryAddress;
}

/**
 * The caller's own watches; every read and write is narrowed to the scope's
 * person. The sync's reads name the workspace instead, since it runs for one
 * and nobody calls it.
 */
export interface WatchedRepositoryRepositoryPort {
  findOwn(scope: AccessScope): Promise<RepositoryWatch[]>;
  /** Idempotent: watching a watched repository changes nothing. */
  watch(scope: AccessScope, watch: RepositoryWatch): Promise<void>;
  /** Idempotent: unwatching one with no row changes nothing. */
  unwatch(scope: AccessScope, watch: RepositoryWatch): Promise<void>;
  /**
   * The watch the workspace's sync reads a repository through: one by an
   * installation before one through a person's tokens, the oldest first;
   * null when nobody in the workspace watches it.
   */
  readerForSystem(
    organizationId: OrganizationId,
    githubRepoId: number,
  ): Promise<RepositoryReader | null>;
}
