import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { likeContains } from '@oppenheimer/backend-core';
import { type AggregateID, OutboxService, Paginated } from '@oppenheimer/backend-ddd';
import { uniqueViolationOf } from '@oppenheimer/backend-ddd/persistence';
import type { OrganizationId } from '@oppenheimer/shared';
import { None, type Option, Some } from 'oxide.ts';
import { type FindOptionsWhere, ILike, In, IsNull, type Repository } from 'typeorm';
import { RoleNameTakenError } from '../application/role-errors.factory';
import type { RoleEntity } from '../domain/role.entity';
import { bumpForNewRoles, bumpForRole } from './authz-version.repository';
import { RoleOrmEntity } from './role.orm-entity';
import type { FindRolesParams, RoleKey, RoleRepositoryPort } from './role.repository.port';
import { RoleMapper } from './roles.mapper';

/** The names the migration gives the two indexes: a global role's name, and one in an organization. */
const NAME_CONSTRAINTS: readonly string[] = ['UQ_role_global_name', 'UQ_role_org_name'];

/**
 * Every write also bumps the authorization version that covers the role, in
 * the same transaction (`bumpForNewRoles` for a create, `bumpForRole` for the
 * rest): a role's rules are cached by version, and an edit that did not move the version would leave a revoked permission
 * live until the cache entry expired.
 */
@Injectable()
export class RoleRepository implements RoleRepositoryPort {
  constructor(
    @InjectRepository(RoleOrmEntity)
    private readonly repository: Repository<RoleOrmEntity>,
    private readonly mapper: RoleMapper,
    private readonly outbox: OutboxService,
  ) {}

  async insert(entity: RoleEntity | RoleEntity[]): Promise<void> {
    const entities = Array.isArray(entity) ? entity : [entity];
    const records = entities.map((e) => this.mapper.toPersistence(e));
    // Not `writeWithEvents`, which opens no transaction for an aggregate that
    // raised no event, and a new role raises none.
    try {
      await this.outbox.transaction(async (manager) => {
        const repository = manager.getRepository(RoleOrmEntity);
        // Cast around TypeORM's `QueryDeepPartialEntity` recursion, which can't
        // represent the free-form `permissions` jsonb (Record<string, unknown>).
        await repository.insert(records as Parameters<typeof repository.insert>[0]);
        await bumpForNewRoles(manager, entities.map(versioned));
        await this.outbox.stageEvents(
          manager,
          entities.flatMap((role) => role.domainEvents),
        );
      });
    } catch (error) {
      // The caller checks the name first; a create racing it is refused here.
      if (isNameTaken(error)) {
        throw new RoleNameTakenError({ cause: error });
      }
      throw error;
    }
    for (const role of entities) role.clearEvents();
  }

  async edit(
    { id, organizationId }: RoleKey,
    change: (role: RoleEntity) => void,
  ): Promise<Option<RoleEntity>> {
    // A transaction whether or not the edit raised an event, as in `insert`.
    return this.outbox.transaction(async (manager) => {
      const repository = manager.getRepository(RoleOrmEntity);
      // Not `FOR UPDATE`: the role may still be assigned while it is edited.
      const record = await repository.findOne({
        where: { id, organizationId: organizationId ?? IsNull() },
        lock: { mode: 'for_no_key_update' },
      });
      if (!record) return None;
      const role = this.mapper.toDomain(record);
      change(role);
      // `save` writes the columns that differ from the locked row, and no others.
      await repository.save(this.mapper.toPersistence(role));
      await bumpForRole(manager, versioned(role));
      await this.outbox.stageEvents(manager, role.domainEvents);
      role.clearEvents();
      return Some(role);
    });
  }

  async findOneById(
    id: string,
    organizationId?: OrganizationId | null,
  ): Promise<Option<RoleEntity>> {
    const record = await this.repository.findOne({
      where: scopedWhere({ id }, organizationId),
    });
    return record ? Some(this.mapper.toDomain(record)) : None;
  }

  async findOneByName(
    name: string,
    organizationId?: OrganizationId | null,
  ): Promise<Option<RoleEntity>> {
    const record = await this.repository.findOne({
      where: scopedWhere({ name }, organizationId),
    });
    return record ? Some(this.mapper.toDomain(record)) : None;
  }

  async findByIds(ids: string[], organizationId?: OrganizationId | null): Promise<RoleEntity[]> {
    if (ids.length === 0) return [];
    const records = await this.repository.find({
      where: scopedWhere({ id: In(ids) }, organizationId),
    });
    return records.map((record) => this.mapper.toDomain(record));
  }

  async findGlobal(): Promise<RoleEntity[]> {
    const records = await this.repository.find({ where: { organizationId: IsNull() } });
    return records.map((record) => this.mapper.toDomain(record));
  }

  async findRoles(params: FindRolesParams): Promise<Paginated<RoleEntity>> {
    const { page, limit, search, organizationId } = params;
    const skip = (page - 1) * limit;

    const [records, count] = await this.repository.findAndCount({
      where: searchWhere(search, organizationId),
      skip,
      take: limit,
      // Names are unique per scope only, so a list holds ties (the global
      // `owner` beside an organization's); the id keeps pages from repeating
      // or skipping one.
      order: { name: 'ASC', id: 'ASC' },
    });

    return new Paginated({
      count,
      limit,
      page,
      data: records.map((record) => this.mapper.toDomain(record)),
    });
  }

  async delete(entity: RoleEntity): Promise<boolean> {
    const id = entity.id as AggregateID;
    // Not `writeWithEvents`: the lock needs a transaction, events or none, and a
    // role another deletion took first owes neither an event nor a bump.
    return this.outbox.transaction(async (manager) => {
      const repository = manager.getRepository(RoleOrmEntity);
      // The role before its version, the order `edit` takes them in: the other
      // way round, a deletion and an edit at once deadlock.
      const record = await repository.findOne({
        where: { id, organizationId: entity.organizationId ?? IsNull() },
        lock: { mode: 'pessimistic_write' },
      });
      if (!record) return false;
      // Before the delete: the bump finds the role's holders through the
      // `user_role` rows the delete cascades away.
      await bumpForRole(manager, versioned(entity));
      const { affected } = await repository.delete({ id });
      // allow(plain-error): the row is locked above, so one is deleted; throwing takes the bump back
      if (affected !== 1) throw new Error(`Deleting role ${id} removed ${affected} rows, not 1`);
      await this.outbox.stageEvents(manager, entity.domainEvents);
      entity.clearEvents();
      return true;
    });
  }
}

function isNameTaken(error: unknown): boolean {
  const constraint = uniqueViolationOf(error);
  return constraint !== null && NAME_CONSTRAINTS.includes(constraint);
}

function versioned(role: RoleEntity): RoleKey {
  return { id: role.id as string, organizationId: role.organizationId };
}

function scopedWhere(
  where: FindOptionsWhere<RoleOrmEntity>,
  organizationId?: OrganizationId | null,
): FindOptionsWhere<RoleOrmEntity> | FindOptionsWhere<RoleOrmEntity>[] {
  if (organizationId === undefined) return where;
  if (organizationId === null) return { ...where, organizationId: IsNull() };
  return [
    { ...where, organizationId: IsNull() },
    { ...where, organizationId },
  ];
}

/**
 * A role matches on its name **or** its description.
 *
 * The description sits on the row under the name, so a reader searching for
 * words they can see there has to find the role — matching the name alone
 * answers a visible phrase with an empty table. TypeORM ORs an array of `where`
 * objects, and the organization scope has to be applied inside each branch
 * rather than around them, or a global role matches on one field and an
 * organization's role on the other.
 */
function searchWhere(
  search: string | undefined,
  organizationId?: OrganizationId | null,
): FindOptionsWhere<RoleOrmEntity> | FindOptionsWhere<RoleOrmEntity>[] {
  if (!search) return scopedWhere({}, organizationId);

  // The term's `%` and `_` match literally.
  const needle = ILike(likeContains(search));

  return [{ name: needle }, { description: needle }].flatMap((match) => {
    const scoped = scopedWhere(match, organizationId);
    return Array.isArray(scoped) ? scoped : [scoped];
  });
}
