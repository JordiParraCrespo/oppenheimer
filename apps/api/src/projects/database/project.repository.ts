import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { type AccessScope, ScopedRepositoryBase } from '@oppenheimer/backend-authz';
import { likeContains } from '@oppenheimer/backend-core';
import {
  type KeysetCursor,
  type KeysetOrder,
  keysetAfter,
  keysetPage,
  OutboxService,
  uniqueViolationOf,
} from '@oppenheimer/backend-ddd';
import type { OrganizationId, ProjectId } from '@oppenheimer/shared';
import { None, type Option, Some } from 'oxide.ts';
import { type EntityManager, In, Repository } from 'typeorm';
import { ProjectChangedDomainEvent } from '../domain/events/project-changed.domain-event';
import {
  type ProjectEntity,
  UNASSIGNED_PROJECT_NAME,
  UNASSIGNED_PROJECT_SLUG,
} from '../domain/project.entity';
import { ProjectResource } from '../projects.resource';
import { ProjectMapper } from './project.mapper';
import { ProjectOrmEntity } from './project.orm-entity';
import type {
  ArchiveOutcome,
  ProjectInsertOutcome,
  ProjectListFilter,
  ProjectListPage,
  ProjectRepositoryPort,
  RestoreOutcome,
} from './project.repository.port';
import { ProjectRepositoryOrmEntity } from './project-repository.orm-entity';

/** The constraint that guards a slug. */
const SLUG_CONSTRAINT = 'UQ_project_organization_slug';

/** The settings held on the project's own row; its repositories are rows of their own. */
const SETTING_COLUMNS = ['name', 'defaultHostId', 'defaultAgent'] as const;

/** The list's order: newest first, the id breaking a tie, so `(createdAt, id)` is unique. */
const PROJECT_ORDER: KeysetOrder = {
  key: '"project"."createdAt"',
  keyType: 'timestamptz',
  id: '"project"."id"',
  idType: 'uuid',
  direction: 'DESC',
};

/** Keeps `IN (...)` valid when the caller asks for no id at all: no project has it. */
const NO_ID = '00000000-0000-0000-0000-000000000000';

/**
 * The reads carry no tenant clause of their own: extending
 * `ScopedRepositoryBase` and naming the resource is the whole of it, so a query
 * and an `ability.can()` cannot disagree about what a scope means.
 */
@Injectable()
export class ProjectRepository
  extends ScopedRepositoryBase<ProjectOrmEntity>
  implements ProjectRepositoryPort
{
  protected readonly resource = ProjectResource;
  protected readonly alias = 'project';

  constructor(
    @InjectRepository(ProjectOrmEntity)
    protected readonly repository: Repository<ProjectOrmEntity>,
    private readonly mapper: ProjectMapper,
    private readonly outbox: OutboxService,
  ) {
    super();
  }

  async insert(entity: ProjectEntity): Promise<ProjectInsertOutcome> {
    try {
      // The row and the change the console hears of commit together.
      await this.outbox.transaction(async (manager) => {
        await manager.getRepository(ProjectOrmEntity).insert(this.mapper.toPersistence(entity));
        await this.insertRepositories(manager, entity);
        await this.outbox.stageEvents(manager, entity.domainEvents);
      });
      entity.clearEvents();
      return 'inserted';
    } catch (error) {
      if (uniqueViolationOf(error) === SLUG_CONSTRAINT) return 'slug-taken';
      throw error;
    }
  }

  async saveSettingsIfActive(
    scope: AccessScope,
    entity: ProjectEntity,
  ): Promise<Option<ProjectEntity>> {
    // The scope's own predicate, reused verbatim as a sub-query: an UPDATE cannot
    // carry the kernel's clauses directly, and rewriting them here by hand is how
    // a write ends up scoped differently from the reads beside it.
    const [reachable, parameters] = this.scopedQuery(scope)
      .select(`${this.alias}.id`)
      .getQueryAndParameters();
    const table = this.repository.metadata.tableName;
    const at = parameters.length;
    // Only what this edit changed: a concurrent edit's settings stay as it wrote them.
    const edited = entity.editedSettings;
    const columns = SETTING_COLUMNS.filter((column) => edited.has(column));
    const assignments = columns.map((column, index) => `"${column}" = $${at + 2 + index}, `);

    return this.outbox.transaction(async (manager) => {
      // TypeORM's Postgres driver returns `[rows, affectedCount]` for an UPDATE.
      const [updated]: [ProjectOrmEntity[], number] = await manager.query(
        `UPDATE "${table}"
            SET ${assignments.join('')}"updatedAt" = $${at + 2 + columns.length}
          WHERE "id" = $${at + 1}
            AND "archivedAt" IS NULL
            AND "id" IN (${reachable})
          RETURNING *`,
        [...parameters, entity.id, ...columns.map((column) => entity[column]), entity.updatedAt],
      );
      // Nothing written, nothing announced.
      if (updated.length === 0) {
        entity.clearEvents();
        return None;
      }

      // The whole set, replaced when it was edited: a project's repositories are
      // configuration, and what a session checked out lives on the session's own rows.
      if (edited.has('repositories')) {
        await manager.getRepository(ProjectRepositoryOrmEntity).delete({ projectId: entity.id });
        await this.insertRepositories(manager, entity);
      }
      await this.outbox.stageEvents(manager, entity.domainEvents);
      entity.clearEvents();
      const repositories = await this.repositoriesOf([entity.id], manager);
      return Some(this.mapper.toDomain(updated[0], repositories.get(entity.id)));
    });
  }

  /**
   * The lock is the port's contract: a session create that reads after an archive
   * commits finds zero rows, and a check asked before the lock could be stale by the
   * time `archivedAt` lands.
   */
  archiveIfUnused(
    scope: AccessScope,
    projectId: ProjectId,
    now: Date,
    stillInUse: () => Promise<boolean>,
  ): Promise<ArchiveOutcome> {
    return this.withLockedProject(scope, projectId, async (project, manager) => {
      // Already retired: nothing to ask and nothing to write.
      if (project.isArchived) return { result: 'archived' as const, project };
      // Where work that names no project goes; retiring it would strand that work.
      if (project.isUnassigned) return { result: 'unassigned' as const, project };
      if (await stillInUse()) return { result: 'in-use' as const, project };

      project.archive(now);
      return { result: 'archived' as const, project: await this.writeArchivedAt(manager, project) };
    });
  }

  restoreIfArchived(scope: AccessScope, projectId: ProjectId, now: Date): Promise<RestoreOutcome> {
    return this.withLockedProject(scope, projectId, async (project, manager) => {
      if (!project.isArchived) return { result: 'active' as const, project };

      project.restore(now);
      return { result: 'restored' as const, project: await this.writeArchivedAt(manager, project) };
    });
  }

  /**
   * One project, locked `FOR UPDATE` through the caller's scope inside an outbox
   * transaction, handed to `decide` with its manager; `not-found` for a project
   * missing or in another workspace alike. The scope's own predicate is reused
   * verbatim as a sub-query, so this lock reaches exactly what the reads do. The
   * transaction wakes the relay after commit only when `decide` staged something.
   */
  private async withLockedProject<Outcome>(
    scope: AccessScope,
    projectId: ProjectId,
    decide: (project: ProjectEntity, manager: EntityManager) => Promise<Outcome>,
  ): Promise<Outcome | { result: 'not-found' }> {
    const [reachable, parameters] = this.scopedQuery(scope)
      .select(`${this.alias}.id`)
      .getQueryAndParameters();
    const table = this.repository.metadata.tableName;

    return this.outbox.transaction(async (manager) => {
      const locked: ProjectOrmEntity[] = await manager.query(
        `SELECT * FROM "${table}"
          WHERE "id" = $${parameters.length + 1} AND "id" IN (${reachable})
          FOR UPDATE`,
        [...parameters, projectId],
      );
      if (locked.length === 0) return { result: 'not-found' as const };

      const repositories = await this.repositoriesOf([projectId], manager);
      return decide(this.mapper.toDomain(locked[0], repositories.get(projectId)), manager);
    });
  }

  /**
   * The locked project's `archivedAt` as its archive or restore left it, and the
   * events that owes, in the same transaction; the stored row read back.
   */
  private async writeArchivedAt(
    manager: EntityManager,
    project: ProjectEntity,
  ): Promise<ProjectEntity> {
    const table = this.repository.metadata.tableName;
    const [updated]: [ProjectOrmEntity[], number] = await manager.query(
      `UPDATE "${table}" SET "archivedAt" = $2, "updatedAt" = $3
        WHERE "id" = $1
      RETURNING *`,
      [project.id, project.archivedAt, project.updatedAt],
    );
    await this.outbox.stageEvents(manager, project.domainEvents);
    project.clearEvents();
    const repositories = await this.repositoriesOf([project.id], manager);
    return this.mapper.toDomain(updated[0], repositories.get(project.id));
  }

  async findPage(
    scope: AccessScope,
    filter: ProjectListFilter,
    limit: number,
    after?: KeysetCursor,
  ): Promise<ProjectListPage> {
    const query = this.scopedQuery(scope);
    if (!filter.includeArchived) query.andWhere('project.archivedAt IS NULL');
    if (filter.unassignedOnly) query.andWhere('project.isUnassigned = true');
    if (filter.ids) query.andWhere('project.id IN (:...ids)', { ids: [...filter.ids, NO_ID] });
    if (filter.names) {
      // The empty name is no project's, so an empty list keeps none.
      query.andWhere(
        `REGEXP_REPLACE(REGEXP_REPLACE(LOWER(project.name), '^[[:space:]]+|[[:space:]]+$', '', 'g'),
          '[[:space:]]+', ' ', 'g') IN (:...names)`,
        { names: [...filter.names.map(readProjectName), ''] },
      );
    }
    if (filter.slugs) {
      // The console names the Unassigned project `unassigned` whatever its slug.
      const unassigned = filter.slugs.includes(UNASSIGNED_PROJECT_SLUG);
      query.andWhere(
        `(project.slug IN (:...slugs)${unassigned ? ' OR project.isUnassigned = true' : ''})`,
        { slugs: [...filter.slugs, ''] },
      );
    }
    if (filter.q) {
      const table = this.repository.manager.getRepository(ProjectRepositoryOrmEntity).metadata
        .tableName;
      query.andWhere(
        `(project.name ILIKE :pattern
          OR EXISTS (SELECT 1 FROM "${table}" "held"
                      WHERE "held"."projectId" = project.id
                        AND "held"."repositoryFullName" ILIKE :pattern)
          ${filter.unassigned ? 'OR project.isUnassigned = true' : ''})`,
        { pattern: likeContains(filter.q) },
      );
    }
    const total = await query.clone().getCount();
    query
      .addSelect(`(${PROJECT_ORDER.key})::text`, 'sortKey')
      .orderBy(PROJECT_ORDER.key, PROJECT_ORDER.direction)
      .addOrderBy(PROJECT_ORDER.id, PROJECT_ORDER.direction)
      // One more than asked for, so "is there another page" needs no second count.
      .limit(limit + 1);
    if (after) {
      const predicate = keysetAfter(PROJECT_ORDER, after);
      query.andWhere(predicate.sql, predicate.params);
    }
    const { entities, raw } = await query.getRawAndEntities<{ sortKey: string }>();
    const page = keysetPage(
      entities.map((record, index) => ({ record, sortKey: String(raw[index]?.sortKey) })),
      limit,
      (row) => ({ key: row.sortKey, id: row.record.id }),
    );
    const repositories = await this.repositoriesOf(page.items.map((row) => row.record.id));
    return {
      items: page.items.map((row) =>
        this.mapper.toDomain(row.record, repositories.get(row.record.id)),
      ),
      total,
      next: page.next,
    };
  }

  async findOneById(scope: AccessScope, id: string): Promise<Option<ProjectEntity>> {
    const record = await this.scopedQuery(scope).andWhere('project.id = :id', { id }).getOne();
    return this.withRepositories(record);
  }

  async findUnassigned(scope: AccessScope): Promise<Option<ProjectEntity>> {
    const record = await this.scopedQuery(scope).andWhere('project.isUnassigned = true').getOne();
    return this.withRepositories(record);
  }

  async eraseWorkspace(organizationId: OrganizationId): Promise<void> {
    await this.repository.delete({ organizationId });
  }

  /**
   * One statement, so there is no window between asking and writing. The slug is
   * `unassigned` unless a project of the workspace already holds it, else that
   * with the first eight characters of the new id; `ON CONFLICT DO NOTHING`
   * covers both the one-per-workspace index and a slug race, and either way the
   * workspace ends with exactly one Unassigned project. A workspace deleted since
   * it was asked for gets none. The change the console hears of commits with the row.
   */
  async provisionUnassigned(organizationId: OrganizationId): Promise<void> {
    const table = this.repository.metadata.tableName;
    await this.outbox.transaction(async (manager) => {
      const written: { id: ProjectId }[] = await manager.query(
        `INSERT INTO "${table}" ("id", "organizationId", "name", "slug", "isUnassigned")
       SELECT id, $1, $2,
              CASE WHEN EXISTS (
                SELECT 1 FROM "${table}" WHERE "organizationId" = $1 AND "slug" = $3
              ) THEN $3 || '-' || substr(id::text, 1, 8) ELSE $3 END,
              true
         FROM (SELECT gen_random_uuid() AS id) minted
        WHERE EXISTS (SELECT 1 FROM "organization" WHERE "id" = $1)
       ON CONFLICT DO NOTHING
       RETURNING "id"`,
        [organizationId, UNASSIGNED_PROJECT_NAME, UNASSIGNED_PROJECT_SLUG],
      );
      await this.outbox.stageEvents(
        manager,
        written.map(
          ({ id }) =>
            new ProjectChangedDomainEvent({
              aggregateId: id,
              organizationId,
              reason: 'the workspace was given its Unassigned project',
            }),
        ),
      );
    });
  }

  /** One project and its repositories, read by the id the scoped read verified. */
  private async withRepositories(record: ProjectOrmEntity | null): Promise<Option<ProjectEntity>> {
    if (!record) return None;
    const repositories = await this.repositoriesOf([record.id]);
    return Some(this.mapper.toDomain(record, repositories.get(record.id)));
  }

  /**
   * The child rows of projects the caller already reached through the scoped
   * read. Never called with an id that did not come from one: the child table
   * declares no resource and carries no scoping of its own.
   */
  private async repositoriesOf(
    projectIds: readonly ProjectId[],
    manager: EntityManager = this.repository.manager,
  ): Promise<Map<string, ProjectRepositoryOrmEntity[]>> {
    const byProject = new Map<string, ProjectRepositoryOrmEntity[]>();
    if (projectIds.length === 0) return byProject;
    const rows = await manager.getRepository(ProjectRepositoryOrmEntity).find({
      where: { projectId: In([...projectIds]) },
      order: { position: 'ASC' },
    });
    for (const row of rows) {
      const list = byProject.get(row.projectId) ?? [];
      list.push(row);
      byProject.set(row.projectId, list);
    }
    return byProject;
  }

  private async insertRepositories(manager: EntityManager, entity: ProjectEntity): Promise<void> {
    const records = this.mapper.toRepositoryRecords(entity);
    if (records.length === 0) return;
    await manager.getRepository(ProjectRepositoryOrmEntity).insert(records);
  }
}

/** A project's name as the `names` filter compares it: any case, ends trimmed, runs of spaces as one. */
function readProjectName(name: string): string {
  return name.trim().replace(/\s+/g, ' ').toLowerCase();
}
