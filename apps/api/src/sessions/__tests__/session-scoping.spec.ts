import { type AccessScope, applyAccessScope } from '@oppenheimer/backend-authz';
import { expectAbility } from '@oppenheimer/backend-authz/testing';
import type { PermissionDefinition } from '@oppenheimer/shared';
import { describe, expect, it, vi } from 'vitest';
import { testId } from '../../__tests__/ids.spec-support';
import { dataSourceFake } from '../../__tests__/nest-fakes.spec-support';
import { SessionResource } from '../sessions.resource';

/**
 * The proof that a session is workspace-owned and nothing more.
 *
 * What makes this resource worth its own spec is the contrast with the host it runs
 * on. A host is a **person's** — own-or-grant, no tenant clause — and a session is
 * the **workspace's**. `work_session.organizationId` is the tenant boundary in this
 * design, so if this predicate ever stopped constraining it, the fact that the host
 * is borrowed would become a cross-tenant read.
 */

function scope(overrides: Partial<AccessScope> = {}): AccessScope {
  return {
    userId: testId('member-1'),
    organizationId: testId('org-acme'),
    teamIds: [],
    grants: new Map(),
    bypass: false,
    ...overrides,
  };
}

/** A query over no connection: the builder is TypeORM's own, and only its clauses are read. */
function queryOn(alias: string) {
  const qb = dataSourceFake().createQueryBuilder().from(alias, alias);
  const andWhere = vi.spyOn(qb, 'andWhere');
  return {
    qb,
    clauses: () => andWhere.mock.calls.map(([clause, parameters]) => ({ clause, parameters })),
  };
}

function whereClausesFor(callerScope: AccessScope) {
  const { qb, clauses } = queryOn('session');
  applyAccessScope(qb, SessionResource, callerScope);
  return clauses().map(({ clause }) => clause);
}

/** What the org-scoped `owner` role holds over sessions, as its migration writes it. */
const WORKSPACE_SESSIONS: PermissionDefinition[] = [
  {
    action: 'manage',
    subject: 'Session',
    // biome-ignore lint/suspicious/noTemplateCurlyInString: a placeholder interpolated when the ability is built
    conditions: { organizationId: '${scope.organizationId}' },
  },
];

describe('session row scoping (SQL)', () => {
  it('constrains the tenant, and that is the whole predicate', () => {
    expect(whereClausesFor(scope({ teamIds: ['team-madrid'] }))).toEqual([
      'session.organizationId = :authzOrganizationId',
    ]);
  });

  it('does not narrow to the caller who created the session', () => {
    // Deliberate: a session is the workspace's work, not the author's. If this ever
    // became `own`, a teammate could not open a terminal on a session they can see.
    expect(whereClausesFor(scope({ userId: testId('someone-else') }))).toEqual([
      'session.organizationId = :authzOrganizationId',
    ]);
  });

  it('returns nothing for a caller with no active workspace', () => {
    expect(whereClausesFor(scope({ organizationId: null }))).toEqual(['1 = 0']);
  });

  it('keeps a platform-tier caller inside the workspace it is acting in', () => {
    expect(whereClausesFor(scope({ bypass: true }))).toEqual([
      'session.organizationId = :authzOrganizationId',
    ]);
  });

  it('drops every filter for a platform-tier caller acting globally', () => {
    expect(whereClausesFor(scope({ bypass: true, organizationId: null }))).toEqual([]);
  });
});

describe('session capabilities (CASL)', () => {
  it('lets a workspace member run the sessions of their own workspace', () => {
    expectAbility(WORKSPACE_SESSIONS, { user: { id: 'member-1' }, scope: scope() })
      .canOn('read', 'Session', { organizationId: 'org-acme' })
      .canOn('create', 'Session', { organizationId: 'org-acme' })
      .canOn('update', 'Session', { organizationId: 'org-acme' })
      .canOn('delete', 'Session', { organizationId: 'org-acme' });
  });

  it('does not let them reach another workspace’s session', () => {
    expectAbility(WORKSPACE_SESSIONS, {
      user: { id: 'member-1' },
      scope: scope(),
    }).cannotOn('read', 'Session', { organizationId: 'org-other' });
  });

  it('does not let them open a terminal on another workspace’s session', () => {
    // The one that matters most: a PTY on somebody else's machine.
    expectAbility(WORKSPACE_SESSIONS, {
      user: { id: 'member-1' },
      scope: scope(),
    }).cannotOn('update', 'Session', { organizationId: 'org-other' });
  });

  it('gives a caller with no active workspace nothing', () => {
    expectAbility(WORKSPACE_SESSIONS, {
      user: { id: 'member-1' },
      scope: scope({ organizationId: null }),
    }).cannotOn('read', 'Session', { organizationId: 'org-acme' });
  });
});

describe('the declaration itself', () => {
  it('names a column for every scope dimension it claims', () => {
    expect(SessionResource.scopes).toEqual(['organization']);
    expect(SessionResource.keys.organization).toBe('organizationId');
    expect(SessionResource.keys.id).toBe('id');
  });

  it('declares CRUD and no fifth verb', () => {
    // An `attach` action would live only in the token picker: a second, unofficial
    // vocabulary for something `update` plus `sessions:write` already says.
    expect(SessionResource.actions.map((action) => action.name)).toEqual([
      'read',
      'create',
      'update',
      'delete',
    ]);
  });

  it('is reachable by scoped credentials', () => {
    expect(SessionResource.credentialScope).toBe('sessions');
  });
});
