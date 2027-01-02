/**
 * Proves that walking `findRoles` page by page reads every role exactly once,
 * when two roles share a name. Names are unique only within one scope
 * (`UQ_role_global_name`, `UQ_role_org_name`), so an organization's list
 * holds the global `owner` beside its own `owner`, and the unscoped list holds
 * every organization's. Postgres returns rows that tie on every `ORDER BY`
 * column in no fixed order, and may pick a different one per query, so an
 * order by name alone can repeat a tied role on one page and skip it on the
 * next. The double below does the same: it honours `where`, `order`, `skip`
 * and `take`, and hands tied rows back in a different order on each call.
 * That the SQL itself is right (the indexes, the scoped `where`) is the
 * integration suite's.
 */

import type { OrganizationId } from '@oppenheimer/shared';
import type { FindOperator } from 'typeorm';
import { describe, expect, it } from 'vitest';
import { testId } from '../../../__tests__/ids.spec-support';
import { outboxServiceFake } from '../../../__tests__/platform-fakes.spec-support';
import { ormRepositoryFake } from '../../../__tests__/store-fakes.spec-support';
import { RoleOrmEntity } from '../role.orm-entity';
import { RoleRepository } from '../role.repository';
import { RoleMapper } from '../roles.mapper';

const ORG_A = testId<OrganizationId>('00000000-0000-4000-8000-00000000000a');
const ORG_B = testId<OrganizationId>('00000000-0000-4000-8000-00000000000b');

function row(id: string, name: string, organizationId: OrganizationId | null): RoleOrmEntity {
  return {
    id,
    name,
    organizationId,
    description: `${name} role`,
    isSystem: organizationId === null,
    permissions: [],
    createdAt: new Date('2026-01-01T00:00:00Z'),
    updatedAt: new Date('2026-01-01T00:00:00Z'),
  };
}

// Ids deliberately out of name order, so a tie-breaker cannot pass by luck.
const ROLES: RoleOrmEntity[] = [
  row('00000000-0000-4000-8000-000000000009', 'owner', null),
  row('00000000-0000-4000-8000-000000000003', 'owner', ORG_A),
  row('00000000-0000-4000-8000-000000000006', 'owner', ORG_B),
  row('00000000-0000-4000-8000-000000000001', 'user', null),
  row('00000000-0000-4000-8000-000000000008', 'user', ORG_A),
  row('00000000-0000-4000-8000-000000000002', 'admin', null),
  row('00000000-0000-4000-8000-000000000007', 'reviewer', ORG_A),
  row('00000000-0000-4000-8000-000000000004', 'reviewer', ORG_B),
  row('00000000-0000-4000-8000-000000000005', 'auditor', ORG_B),
];

type Where = Record<string, unknown>;
type Options = {
  where: Where | Where[];
  order: Record<string, 'ASC' | 'DESC'>;
  skip: number;
  take: number;
};

function isOperator(value: unknown): value is FindOperator<unknown> {
  return typeof value === 'object' && value !== null && 'type' in value;
}

function matches(record: RoleOrmEntity, clause: Where): boolean {
  return Object.entries(clause).every(([column, expected]) => {
    const actual = record[column as keyof RoleOrmEntity];
    if (!isOperator(expected)) return actual === expected;
    if (expected.type === 'isNull') return actual === null;
    if (expected.type === 'ilike') {
      const needle = String(expected.value)
        .replace(/^%|%$/g, '')
        .replace(/\\([\\%_])/g, '$1')
        .toLowerCase();
      return typeof actual === 'string' && actual.toLowerCase().includes(needle);
    }
    throw new Error(`The double does not evaluate ${expected.type}`);
  });
}

/**
 * The table as Postgres reads it: what `where` selects, in an order that
 * changes from one query to the next before `order` is applied (a stable
 * sort keeps it among rows `order` cannot tell apart), then the page.
 */
function repositoryOver(table: RoleOrmEntity[]) {
  let call = 0;
  const findAndCount = async (options: Options): Promise<[RoleOrmEntity[], number]> => {
    call += 1;
    const clauses = Array.isArray(options.where) ? options.where : [options.where];
    const selected = table.filter((record) => clauses.some((clause) => matches(record, clause)));
    const scan = call % 2 === 0 ? [...selected].reverse() : selected;
    const keys = Object.entries(options.order);
    const sorted = [...scan].sort((a, b) => {
      for (const [column, direction] of keys) {
        const left = String(a[column as keyof RoleOrmEntity]);
        const right = String(b[column as keyof RoleOrmEntity]);
        if (left !== right) return (left < right ? -1 : 1) * (direction === 'ASC' ? 1 : -1);
      }
      return 0;
    });
    return [sorted.slice(options.skip, options.skip + options.take), selected.length];
  };
  return new RoleRepository(
    ormRepositoryFake(RoleOrmEntity, { findAndCount }),
    new RoleMapper(),
    outboxServiceFake(),
  );
}

async function walk(
  repository: RoleRepository,
  params: { limit: number; search?: string; organizationId?: OrganizationId | null },
) {
  const pages = [];
  for (let page = 1; ; page += 1) {
    const result = await repository.findRoles({ ...params, page });
    pages.push(result);
    if (page * params.limit >= result.count) break;
  }
  return {
    ids: pages.flatMap((result) => result.data.map((role) => role.id as string)),
    names: pages.flatMap((result) => result.data.map((role) => role.name)),
    counts: pages.map((result) => result.count),
    sizes: pages.map((result) => result.data.length),
  };
}

function expectedIds(filter: (record: RoleOrmEntity) => boolean): string[] {
  return ROLES.filter(filter)
    .sort((a, b) => {
      const isBefore = a.name === b.name ? a.id < b.id : a.name < b.name;
      return isBefore ? -1 : 1;
    })
    .map((record) => record.id);
}

describe('RoleRepository.findRoles paging over names shared across scopes', () => {
  it('reads an organization’s list, where its `owner` ties with the global one, once each in name then id order', async () => {
    const repository = repositoryOver(ROLES);
    const visible = (r: RoleOrmEntity) => r.organizationId === null || r.organizationId === ORG_A;

    const { ids, names, counts, sizes } = await walk(repository, {
      limit: 1,
      organizationId: ORG_A,
    });

    expect(ids).toEqual(expectedIds(visible));
    expect(names).toEqual(['admin', 'owner', 'owner', 'reviewer', 'user', 'user']);
    expect(counts).toEqual(Array(6).fill(6));
    expect(sizes).toEqual(Array(6).fill(1));
  });

  it('reads the unscoped list, where three organizations share names, once each with pages split inside a tie', async () => {
    const repository = repositoryOver(ROLES);

    const { ids, counts, sizes } = await walk(repository, { limit: 2 });

    expect(ids).toEqual(expectedIds(() => true));
    expect(new Set(ids).size).toBe(ROLES.length);
    expect(counts).toEqual(Array(5).fill(ROLES.length));
    expect(sizes).toEqual([2, 2, 2, 2, 1]);
  });

  it('reads only the global roles when the scope is global', async () => {
    const repository = repositoryOver(ROLES);

    const { ids, counts } = await walk(repository, { limit: 2, organizationId: null });

    expect(ids).toEqual(expectedIds((r) => r.organizationId === null));
    expect(counts).toEqual([3, 3]);
  });

  it('keeps the search and its total while it breaks a tie the search leaves', async () => {
    const repository = repositoryOver(ROLES);
    const visible = (r: RoleOrmEntity) =>
      (r.organizationId === null || r.organizationId === ORG_B) && r.name.includes('owner');

    const { ids, counts } = await walk(repository, {
      limit: 1,
      search: 'OWN',
      organizationId: ORG_B,
    });

    expect(ids).toEqual(expectedIds(visible));
    expect(ids).toHaveLength(2);
    expect(counts).toEqual([2, 2]);
  });
});
