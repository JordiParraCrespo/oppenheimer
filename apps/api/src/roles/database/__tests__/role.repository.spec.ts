import type { OrganizationId } from '@oppenheimer/shared';
import { IsNull } from 'typeorm';
import { describe, expect, it, vi } from 'vitest';
import { testId } from '../../../__tests__/ids.spec-support';
import { outboxServiceFake } from '../../../__tests__/platform-fakes.spec-support';
import { entityManagerFake, ormRepositoryFake } from '../../../__tests__/store-fakes.spec-support';
import { RoleEntity } from '../../domain/role.entity';
import { Permission } from '../../domain/value-objects/permission.value-object';
import { RoleOrmEntity } from '../role.orm-entity';
import { RoleRepository } from '../role.repository';
import { RoleMapper } from '../roles.mapper';

function roleIn(organizationId: OrganizationId | null): RoleEntity {
  return RoleEntity.create({
    id: 'role-1',
    props: {
      name: 'reviewer',
      description: null,
      isSystem: false,
      organizationId,
      permissions: [Permission.fromDefinition({ action: 'read', subject: 'Session' })],
    },
  });
}

/**
 * The adapter over a stubbed outbox whose transaction manager records every
 * statement, in order, so a bump can be shown to run inside the write's
 * transaction and before or after the write itself.
 */
function repositoryWith(stored: RoleEntity | null = null) {
  const log: string[] = [];
  let affected = 1;
  const roles = ormRepositoryFake(RoleOrmEntity, {
    insert: vi.fn(async () => {
      log.push('insert');
      return {};
    }),
    findOne: vi.fn(async () => stored && new RoleMapper().toPersistence(stored)),
    save: vi.fn(async (record: RoleOrmEntity) => {
      log.push('save');
      return { ...record, createdAt: new Date(), updatedAt: new Date() };
    }),
    delete: vi.fn(async () => {
      log.push('delete');
      return { affected };
    }),
  });
  const manager = entityManagerFake({
    getRepository: vi.fn(() => roles),
    query: vi.fn(async (sql: string) => {
      log.push(sql.includes('user_role_version') ? 'bump:users' : sql);
    }),
  });
  const outbox = outboxServiceFake({
    writeWithEvents: (_entities, work) => work(manager),
    transaction: (work) => work(manager),
    stageEvents: async () => undefined,
  });
  vi.spyOn(outbox, 'writeWithEvents');
  vi.spyOn(outbox, 'transaction');
  const find = vi.fn().mockResolvedValue([]);
  const repository = new RoleRepository(
    ormRepositoryFake(RoleOrmEntity, { find }),
    new RoleMapper(),
    outbox,
  );
  const removes = (rows: number) => {
    affected = rows;
  };
  return { repository, manager, outbox, log, find, removes };
}

const ORG_BUMP =
  'UPDATE "organization" SET "roleVersion" = "roleVersion" + 1 WHERE "id" = ANY($1::uuid[])';
const CATALOG_BUMP = 'UPDATE "role_catalog_version" SET "version" = "version" + 1 WHERE "id" = 1';

describe('RoleRepository: version bumps', () => {
  describe.each([
    ['insert', (r: RoleRepository, e: RoleEntity) => r.insert(e), 'insert', 'transaction'],
    [
      'edit',
      (r: RoleRepository, e: RoleEntity) =>
        r.edit({ id: 'role-1', organizationId: e.organizationId }, () => undefined),
      'save',
      'transaction',
    ],
  ] as const)('%s', (_name, write, statement, unit) => {
    it('of a global role bumps the role catalog, in the write’s transaction', async () => {
      const { repository, log, outbox } = repositoryWith(roleIn(null));

      await write(repository, roleIn(null));

      expect(outbox[unit]).toHaveBeenCalledTimes(1);
      expect(log).toEqual([statement, CATALOG_BUMP]);
    });
  });

  it('an edit of an organization’s role bumps that organization and its holders elsewhere', async () => {
    const { repository, log, manager } = repositoryWith(roleIn(testId('org-1')));

    await repository.edit({ id: 'role-1', organizationId: testId('org-1') }, () => undefined);

    expect(log).toEqual(['save', ORG_BUMP, 'bump:users']);
    expect(manager.query).toHaveBeenCalledWith(ORG_BUMP, [['org-1']]);
    expect(manager.query).toHaveBeenCalledWith(expect.stringContaining('"user_role_version"'), [
      'role-1',
      'org-1',
    ]);
  });

  // Breaks when each role is bumped and staged on its own: a seed or an import
  // of many roles is then several queries for each.
  it('inserts several roles with one bump for each home, and one stage', async () => {
    const { repository, manager, log, outbox } = repositoryWith();
    vi.spyOn(outbox, 'stageEvents');

    await repository.insert([
      roleIn(testId('org-1')),
      roleIn(testId('org-2')),
      roleIn(testId('org-1')),
      roleIn(null),
    ]);

    expect(log).toEqual(['insert', CATALOG_BUMP, ORG_BUMP]);
    expect(manager.query).toHaveBeenCalledWith(ORG_BUMP, [['org-1', 'org-2']]);
    expect(outbox.stageEvents).toHaveBeenCalledTimes(1);
  });

  describe('delete', () => {
    it('of a global role bumps the catalog before the cascade', async () => {
      const { repository, log } = repositoryWith(roleIn(null));

      await repository.delete(roleIn(null));

      expect(log).toEqual([CATALOG_BUMP, 'delete']);
    });

    it('of an organization’s role bumps its holders while their assignments still exist', async () => {
      const { repository, log } = repositoryWith(roleIn(testId('org-1')));

      await repository.delete(roleIn(testId('org-1')));

      expect(log).toEqual([ORG_BUMP, 'bump:users', 'delete']);
    });

    it('fails, so its transaction rolls the bump back, when the locked role is not removed', async () => {
      const { repository, outbox, removes } = repositoryWith(roleIn(testId('org-1')));
      vi.spyOn(outbox, 'stageEvents');
      removes(0);

      await expect(repository.delete(roleIn(testId('org-1')))).rejects.toThrow('removed 0 rows');

      expect(outbox.stageEvents).not.toHaveBeenCalled();
    });
  });
});

describe('RoleRepository.findGlobal', () => {
  it('reads the global rows only', async () => {
    const { repository, find } = repositoryWith();

    await repository.findGlobal();

    expect(find).toHaveBeenCalledWith({ where: { organizationId: IsNull() } });
  });
});
