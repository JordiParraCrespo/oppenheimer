import { DataSource, type ObjectLiteral } from 'typeorm';
import { describe, expect, it } from 'vitest';
import { defineResource } from '../registry/resource-definition';
import type { AccessScope } from './access-scope';
import { applyAccessScope } from './apply-access-scope';

/**
 * TypeORM's own `SelectQueryBuilder`, with no connection behind it, recording
 * the clauses it was handed instead of building SQL from them. The unit under test only ever calls `andWhere`, so exercising it
 * against a fake keeps these tests free of a database while still asserting the
 * exact SQL fragments and parameters produced.
 */
function fakeQueryBuilder(alias = 'project') {
  const calls: { clause: string; parameters?: Record<string, unknown> }[] = [];
  const builder = new DataSource({ type: 'postgres' })
    .createQueryBuilder()
    .from<ObjectLiteral>('records', alias);
  return Object.assign(builder, {
    andWhere(clause: string, parameters?: Record<string, unknown>) {
      calls.push({ clause, parameters });
      return builder;
    },
    calls,
  });
}

const TeamScoped = defineResource({
  subject: 'Project',
  label: 'Projects',
  group: 'projects',
  actions: [{ name: 'read' }],
  keys: {
    organization: 'organizationId',
    team: 'teamId',
    owner: 'ownerId',
    id: 'id',
  },
  scopes: ['organization', 'team', 'own', 'grant'],
});

const OrgOnly = defineResource({
  subject: 'Host',
  label: 'Hosts',
  group: 'hosts',
  actions: [{ name: 'read' }],
  keys: { organization: 'organizationId' },
  scopes: ['organization'],
});

const PersonOwned = defineResource({
  subject: 'Machine',
  label: 'Machines',
  group: 'hosts',
  actions: [{ name: 'read' }],
  keys: { owner: 'ownerUserId', id: 'id' },
  scopes: ['own', 'grant'],
});

function scope(overrides: Partial<AccessScope> = {}): AccessScope {
  return {
    userId: 'user-1',
    organizationId: 'org-1',
    teamIds: [],
    grants: new Map(),
    bypass: false,
    ...overrides,
  };
}

describe('applyAccessScope', () => {
  it('keeps a bypass scope inside its active organization, and drops only the slice', () => {
    // An admin's console listed every workspace's projects, one Unassigned each,
    // when the bypass skipped the tenant clause too.
    const qb = fakeQueryBuilder();
    applyAccessScope(qb, TeamScoped, scope({ bypass: true }));

    expect(qb.calls).toEqual([
      {
        clause: 'project.organizationId = :authzOrganizationId',
        parameters: { authzOrganizationId: 'org-1' },
      },
    ]);
  });

  it('leaves the query untouched for a bypass scope with no active organization', () => {
    const qb = fakeQueryBuilder();
    applyAccessScope(qb, TeamScoped, scope({ bypass: true, organizationId: null }));
    expect(qb.calls).toHaveLength(0);
  });

  it('always constrains the tenant, conjunctively', () => {
    const qb = fakeQueryBuilder();
    applyAccessScope(qb, TeamScoped, scope({ teamIds: ['team-a'] }));

    expect(qb.calls[0].clause).toBe('project.organizationId = :authzOrganizationId');
    expect(qb.calls[0].parameters).toEqual({ authzOrganizationId: 'org-1' });
  });

  it('ORs the narrowing dimensions together', () => {
    const qb = fakeQueryBuilder();
    applyAccessScope(
      qb,
      TeamScoped,
      scope({
        teamIds: ['team-a', 'team-b'],
        grants: new Map([['Project', new Set(['project-9'])]]),
      }),
    );

    const [, narrowing] = qb.calls;
    expect(narrowing.clause).toBe(
      '(project.teamId IN (:...authzTeamIds) OR project.ownerId = :authzUserId OR project.id IN (:...authzGrantIds))',
    );
    expect(narrowing.parameters).toEqual({
      authzTeamIds: ['team-a', 'team-b'],
      authzUserId: 'user-1',
      authzGrantIds: ['project-9'],
    });
  });

  it("skips narrowing entirely for an 'all' grant", () => {
    const qb = fakeQueryBuilder();
    applyAccessScope(qb, TeamScoped, scope({ grants: new Map([['Project', 'all']]) }));

    // Tenant clause only — the grant already covers every row inside it.
    expect(qb.calls).toHaveLength(1);
    expect(qb.calls[0].clause).toContain('organizationId');
  });

  it('requires no narrowing clause for an organization-only resource', () => {
    const qb = fakeQueryBuilder('invoice');
    applyAccessScope(qb, OrgOnly, scope());

    expect(qb.calls).toHaveLength(1);
    expect(qb.calls[0].clause).toBe('invoice.organizationId = :authzOrganizationId');
  });

  it('fails closed when no dimension yields a clause', () => {
    // The caller is in no team and holds no grants. A resource without an
    // `own` key would leave nothing to match — that must mean "no rows", never
    // "every row".
    const noOwner = defineResource({
      subject: 'Report',
      label: 'Reports',
      group: 'projects',
      actions: [{ name: 'read' }],
      keys: { organization: 'organizationId', team: 'teamId' },
      scopes: ['organization', 'team'],
    });

    const qb = fakeQueryBuilder('report');
    applyAccessScope(qb, noOwner, scope({ teamIds: [] }));

    expect(qb.calls.at(-1)?.clause).toBe('1 = 0');
  });

  it('fails closed when the caller has no active organization', () => {
    const qb = fakeQueryBuilder();
    applyAccessScope(qb, TeamScoped, scope({ organizationId: null, teamIds: ['team-a'] }));

    expect(qb.calls).toHaveLength(1);
    expect(qb.calls[0].clause).toBe('1 = 0');
  });

  it("keeps a bypass scope to a person's own rows, where there is no tenant to keep it inside", () => {
    // What breaks this: a platform admin's console listing every user's hosts
    // (a host is someone's machine, with no organization key) in their own New
    // session picker, and starting sessions on them.
    const qb = fakeQueryBuilder('machine');
    applyAccessScope(qb, PersonOwned, scope({ bypass: true }));
    expect(qb.calls).toEqual([
      { clause: '(machine.ownerUserId = :authzUserId)', parameters: { authzUserId: 'user-1' } },
    ]);
  });

  it("does not let an `all` grant widen a person's own rows past the caller's", () => {
    // What breaks this: an `all` grant over hosts reaching every host on the
    // deployment, since nothing else bounds a resource with no tenant.
    const qb = fakeQueryBuilder('machine');
    applyAccessScope(qb, PersonOwned, scope({ grants: new Map([['Machine', 'all']]) }));
    expect(qb.calls).toEqual([
      { clause: '(machine.ownerUserId = :authzUserId)', parameters: { authzUserId: 'user-1' } },
    ]);
  });
});

describe('defineResource', () => {
  it('rejects a scope dimension with no column to filter on', () => {
    expect(() =>
      defineResource({
        subject: 'Broken',
        label: 'Broken',
        group: 'projects',
        actions: [{ name: 'read' }],
        keys: { organization: 'organizationId' },
        scopes: ['organization', 'team'],
      }),
    ).toThrow(/keys.team/);
  });

  it('rejects a duplicate action', () => {
    expect(() =>
      defineResource({
        subject: 'Dupe',
        label: 'Dupe',
        group: 'projects',
        actions: [{ name: 'read' }, { name: 'read' }],
        keys: { organization: 'organizationId' },
        scopes: ['organization'],
      }),
    ).toThrow(/twice/);
  });

  it('defaults the id key so grant scoping works without repeating it', () => {
    const resource = defineResource({
      subject: 'Thing',
      label: 'Thing',
      group: 'projects',
      actions: [{ name: 'read' }],
      keys: { organization: 'organizationId' },
      scopes: ['organization', 'grant'],
    });

    expect(resource.keys.id).toBe('id');
  });
});
