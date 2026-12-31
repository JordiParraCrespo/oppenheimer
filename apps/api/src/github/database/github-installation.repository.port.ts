import type { AccessScope } from '@oppenheimer/backend-authz';
import type { OrganizationId, UserId } from '@oppenheimer/shared';
import type { Option } from 'oxide.ts';
import type { ListPage, ListPageRequest } from '../../config/list-page';
import type { GithubInstallationEntity } from '../domain/github-installation.entity';

/** What a webhook delivery changes about an installation nobody asked us about. */
export interface InstallationStatusChange {
  githubInstallationId: number;
  /** `undefined` leaves the column alone; `null` clears a suspension. */
  suspendedAt?: Date | null;
  /** Set when GitHub says the App was uninstalled. */
  deletedAt?: Date;
  /**
   * GitHub's own time of the change. A suspend or unsuspend applies only when
   * it is at least as new as the last one the row took (`statusChangedAt`), so
   * a late retry or a replayed older body cannot undo a newer one. An uninstall
   * is terminal for its installation id and applies whatever the order.
   */
  occurredAt: Date;
}

/**
 * What a status change did: `applied`; `stale`, a live row holds a newer
 * suspend or unsuspend; or `missing`, no workspace holds a live row for it.
 */
export type InstallationStatusChangeResult = 'applied' | 'stale' | 'missing';

/** What a reconnect was decided on. */
export interface ReconnectCondition {
  /** How the row was read: a live one refreshed, or a disconnected one revived. */
  from: 'live' | 'disconnected';
  /** Taken before GitHub was asked: a suspend or unsuspend GitHub dates later than this stays. */
  askedAt: Date;
}

/**
 * Every read a *request* makes takes an {@link AccessScope}: putting it in the
 * signature turns "this query is authorized" from something a handler has to
 * remember into something the compiler asks for. The reads that do not take one
 * are named for why — a webhook and a token mint have no caller — and are the
 * only doors past the tenant predicate.
 *
 * This deliberately does not extend `RepositoryPort`: that interface's
 * `findAll()` and `findOneById(id)` take no scope, and offering them here would
 * reintroduce exactly the unscoped reads the kernel exists to make impossible.
 */
export interface GithubInstallationRepositoryPort {
  /** Throws `GITHUB_003` rather than a driver error when the claim is taken. */
  insert(entity: GithubInstallationEntity): Promise<void>;
  /**
   * Writes what GitHub reported about an installation claimed again, only while
   * the row still is what `condition` read; whether it did. A row that was
   * disconnected, uninstalled or revived since is left alone, and the events a
   * revival owes are staged only with the write. Throws `GITHUB_003` when
   * another workspace took the claim.
   */
  saveReconnect(entity: GithubInstallationEntity, condition: ReconnectCondition): Promise<boolean>;
  /**
   * Marks a live row disconnected and writes nothing else, so a suspension a
   * webhook recorded since the read stays. One already disconnected keeps its
   * first `deletedAt`.
   */
  saveDisconnect(entity: GithubInstallationEntity): Promise<void>;
  /** Live installations the caller can reach, newest first. */
  findAll(scope: AccessScope): Promise<GithubInstallationEntity[]>;
  /** One page of them, and how many there are in all. */
  findPage(scope: AccessScope, page: ListPageRequest): Promise<ListPage<GithubInstallationEntity>>;
  /** `None` for a missing, disconnected, or out-of-scope installation. */
  findOneById(scope: AccessScope, id: string): Promise<Option<GithubInstallationEntity>>;
  /**
   * The **live** row for a GitHub installation id, across every workspace.
   *
   * There is at most one, held up by a partial unique index, and that is what
   * makes a second workspace's claim a 409. Disconnected rows are history and
   * are deliberately not returned: they neither block a new claim nor deserve a
   * webhook's status write.
   */
  findLiveByGithubInstallationId(
    githubInstallationId: number,
  ): Promise<Option<GithubInstallationEntity>>;
  /**
   * This workspace's own disconnected row for a GitHub installation id, if it
   * has one — the row a reconnect revives rather than duplicating.
   */
  findDisconnectedForOrganization(
    organizationId: OrganizationId,
    githubInstallationId: number,
  ): Promise<Option<GithubInstallationEntity>>;
  /**
   * By id, with no access scope, for minting a repository token.
   *
   * A mint runs for a host rather than for a caller, so there is no request
   * scope to apply. The id is not a caller's input: it comes from a row the
   * caller already read under its own tenant scope, and the returned aggregate
   * carries `organizationId` so the caller can assert that itself.
   */
  findOneByIdForTokenMint(id: string): Promise<Option<GithubInstallationEntity>>;
  /**
   * Apply a webhook's status change with one conditional statement, touching
   * only the columns it names and only while the row is still live.
   *
   * Deliberately not a load-mutate-save of the aggregate: a delivery that read
   * the row just before a disconnect committed would write the whole aggregate
   * back, `deletedAt` included, and resurrect a claim the workspace had given
   * up. Ordered by `occurredAt` (see {@link InstallationStatusChange});
   * `now` is only the row's `updatedAt`.
   */
  applyStatusChange(
    change: InstallationStatusChange,
    now: Date,
  ): Promise<InstallationStatusChangeResult>;
  /**
   * Whether a row names `userId` as who connected it, in any workspace but
   * `organizationIds`. Unscoped: it is asked for deleting the account.
   */
  namesUserOutside(userId: UserId, organizationIds: readonly OrganizationId[]): Promise<boolean>;
}
