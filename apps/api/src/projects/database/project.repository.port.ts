import type { AccessScope } from '@oppenheimer/backend-authz';
import type { KeysetCursor } from '@oppenheimer/backend-ddd';
import type { OrganizationId, ProjectId } from '@oppenheimer/shared';
import type { Option } from 'oxide.ts';
import type { ProjectEntity } from '../domain/project.entity';

/** What narrows the projects list. */
export interface ProjectListFilter {
  /** Retired projects too. */
  includeArchived?: boolean;
  /**
   * Only the projects whose name, or one of whose repositories' `owner/repo`,
   * holds this, case-insensitive and literally.
   */
  q?: string;
  /** The search matched the reader's label for the Unassigned project: keep it too. */
  unassigned?: boolean;
  /** Only these projects. */
  ids?: readonly string[];
  /**
   * Only the projects with one of these names as a person reads them: any
   * case, the ends trimmed and each run of spaces one space.
   */
  names?: readonly string[];
  /** Only the projects with these slugs; `unassigned` names the Unassigned project too. */
  slugs?: readonly string[];
  /** Only the workspace's Unassigned project. */
  unassignedOnly?: boolean;
}

/** One page of projects, how many the filter keeps, and where the next page starts. */
export interface ProjectListPage {
  items: ProjectEntity[];
  total: number;
  next: KeysetCursor | null;
}

/**
 * What inserting a project came back with. The only race is the slug: another
 * project of the workspace may hold it.
 */
export type ProjectInsertOutcome = 'inserted' | 'slug-taken';

/**
 * What archiving came back with. Every result but `not-found` carries the project;
 * the command reads only the one `in-use`, which its refusal names. `not-found`
 * covers a project that is missing and one in another workspace alike.
 */
export type ArchiveOutcome =
  | { result: 'archived' | 'in-use' | 'unassigned'; project: ProjectEntity }
  | { result: 'not-found' };

/**
 * What restoring came back with: the project, restored now or already active;
 * `not-found` for a project that is missing or in another workspace alike.
 */
export type RestoreOutcome =
  | { result: 'restored' | 'active'; project: ProjectEntity }
  | { result: 'not-found' };

/**
 * Every read takes an {@link AccessScope}, which is what turns "this query is
 * authorized" from something a handler has to remember into something the
 * compiler asks for; the adapter throws rather than falling back to an
 * unfiltered query if one is ever missing.
 *
 * This deliberately does not extend `RepositoryPort<ProjectEntity>`:
 * that interface's `findAll()` and `findOneById(id)` take no scope, and offering
 * them here would reintroduce the unscoped reads the kernel exists to prevent.
 */
export interface ProjectRepositoryPort {
  /**
   * Insert a project with its repositories, in one transaction. `slug-taken` when
   * another project of the workspace holds the slug.
   */
  insert(entity: ProjectEntity): Promise<ProjectInsertOutcome>;
  /**
   * Write the settings this edit changed (the name, the defaults, the
   * repositories as a whole set) to a project that is still active, returning
   * the stored project. A setting it left alone keeps what a concurrent edit
   * wrote.
   *
   * `None` when nothing was updated: the project is gone or archived. A targeted
   * `UPDATE … WHERE "archivedAt" IS NULL` rather than writing the whole
   * aggregate back, so a save that loaded before an archive cannot carry a
   * stale `archivedAt` over it; edited repositories are replaced in the same
   * transaction, and only when that update landed.
   */
  saveSettingsIfActive(scope: AccessScope, entity: ProjectEntity): Promise<Option<ProjectEntity>>;
  /**
   * Retire a project, in one transaction with the question that decides it. The row is
   * locked `FOR UPDATE` before `stillInUse` is asked and until `archivedAt` is written,
   * while creating a session takes a share lock on the same row in its insert
   * transaction, so "an archived project holds no unresolved session" is a fact:
   * whichever waits sees the other's committed work and refuses. A callback, because the
   * answer has to be read inside the lock. `now` is what `archivedAt` becomes.
   */
  archiveIfUnused(
    scope: AccessScope,
    projectId: ProjectId,
    now: Date,
    stillInUse: () => Promise<boolean>,
  ): Promise<ArchiveOutcome>;
  /**
   * Bring an archived project back, in one transaction: the row is locked
   * `FOR UPDATE` through the caller's scope, its `archivedAt` cleared, and the
   * change it owes staged with the write. An active project is answered as
   * `active` and nothing is written.
   */
  restoreIfArchived(scope: AccessScope, projectId: ProjectId, now: Date): Promise<RestoreOutcome>;
  /**
   * One page of the projects the caller can reach under `filter`, newest first
   * on `(createdAt, id)`, after `after` when it is set, and how many the filter
   * keeps in all. Archived rows are left out unless asked for: a retired
   * project keeps its slug for ever, so the listing would otherwise fill with
   * rows nobody can put work in.
   */
  findPage(
    scope: AccessScope,
    filter: ProjectListFilter,
    limit: number,
    after?: KeysetCursor,
  ): Promise<ProjectListPage>;
  /** `None` both for a missing project and for one outside the caller's scope. */
  findOneById(scope: AccessScope, id: string): Promise<Option<ProjectEntity>>;
  /** The workspace's Unassigned project, when it has been provisioned. */
  findUnassigned(scope: AccessScope): Promise<Option<ProjectEntity>>;
  /**
   * Give a workspace its Unassigned project if it has none. Idempotent and safe
   * to race: the partial unique index on `isUnassigned` decides, and a loser
   * writes nothing. Keyed by the organization rather than a scope, because the
   * workspace's own provisioning calls it before anyone has a scope in it.
   */
  provisionUnassigned(organizationId: OrganizationId): Promise<void>;
  /**
   * Delete every project of a workspace, its repositories with it. Only
   * deleting the account that owns the workspace asks it, after the sessions
   * that refuse to lose their project are gone.
   */
  eraseWorkspace(organizationId: OrganizationId): Promise<void>;
}
