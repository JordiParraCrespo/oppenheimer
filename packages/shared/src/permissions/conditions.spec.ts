import { subject } from '@casl/ability';
import { describe, expect, it } from 'vitest';
import {
  type AbilityContext,
  defineAbilitiesFromPermissions,
  type PermissionDefinition,
  roleConditionProblems,
  SYSTEM_ROLE_PERMISSIONS,
} from './index.js';

/**
 * Conditions against the real CASL engine. The regression: CASL answers "no
 * match" to an operator it does not know, so a `cannot` written with one was
 * saved, shown, and denied nothing.
 */

type Conditions = Record<string, unknown>;

const ROW = {
  id: 'row-1',
  status: 'open',
  priority: 3,
  ownerId: 'user-1',
  organizationId: 'org-1',
  tags: ['a', 'b'],
  owner: { name: 'Ada' },
  members: [{ name: 'Ada', age: 36 }],
};
const CONTEXT: AbilityContext = {
  user: { id: 'user-1', role: 'user' },
  activeOrganizationId: 'org-1',
  activeTeamId: null,
};

const reads = (rules: Omit<PermissionDefinition, 'action' | 'subject'>[], context = CONTEXT) => {
  const ability = defineAbilitiesFromPermissions(
    rules.map((rule) => ({ action: 'read', subject: 'Session', ...rule })),
    context,
  );
  return {
    aSession: ability.can('read', 'Session'),
    theRow: ability.can('read', subject('Session', { ...ROW }) as never),
  };
};
const allowing = (conditions: Conditions, context = CONTEXT) => reads([{ conditions }], context);
const denying = (conditions: Conditions, context = CONTEXT) =>
  reads([{}, { conditions, inverted: true }], context);

/** Each supported form, written to match `ROW`. */
const SUPPORTED: Conditions[] = [
  { status: 'open' },
  { 'owner.name': 'Ada' },
  { tags: 'a' },
  { status: 'open', priority: 3 },
  { status: { $eq: 'open' } },
  { status: { $ne: 'closed' } },
  { priority: { $gt: 2 } },
  { priority: { $gte: 3, $lt: 4 } },
  { priority: { $lte: 3 } },
  { status: { $in: ['open', 'closed'] } },
  { status: { $nin: ['closed'] } },
  { status: { $exists: true } },
  { status: { $regex: '^op' } },
  { status: { $regex: '^OP', $options: 'i' } },
  { tags: { $size: 2 } },
  { tags: { $all: ['b'] } },
  { tags: { $elemMatch: { $eq: 'b' } } },
  { members: { $elemMatch: { name: 'Ada', age: { $gt: 30 } } } },
  { ownerId: '${user.id}' },
  { ownerId: { $in: ['${user.id}', 'someone'] } },
  { organizationId: '${activeOrganizationId}' },
];

/** What the engine never matches, or throws on when it meets a row, and where each is wrong. */
const UNSUPPORTED: [Conditions, (string | number)[]][] = [
  [{ $or: [{ status: 'open' }] }, ['$or']],
  [{ $and: [{ status: 'open' }] }, ['$and']],
  [{ $nor: [{ status: 'closed' }] }, ['$nor']],
  [{ $not: { status: 'closed' } }, ['$not']],
  [{ $where: 'true' }, ['$where']],
  [{ status: 'open', $or: [{ priority: 3 }] }, ['$or']],
  [{ status: { $not: { $eq: 'closed' } } }, ['status', '$not']],
  [{ status: { $contains: 'op' } }, ['status', '$contains']],
  [{ members: { $elemMatch: { $or: [{ name: 'Ada' }] } } }, ['members', '$elemMatch', '$or']],
  [{ owner: { name: 'Ada' } }, ['owner']],
  [{ status: { $eq: 'open', other: 1 } }, ['status']],
  [{ status: {} }, ['status']],
  [{ tags: ['a', 'b'] }, ['tags']],
  [{ status: { $eq: { a: 1 } } }, ['status', '$eq']],
  [{ status: { $in: 'open' } }, ['status', '$in']],
  [{ status: { $in: [{ a: 1 }] } }, ['status', '$in']],
  [{ priority: { $gt: [1] } }, ['priority', '$gt']],
  [{ priority: { $gt: null } }, ['priority', '$gt']],
  [{ status: { $exists: 'yes' } }, ['status', '$exists']],
  [{ tags: { $size: '2' } }, ['tags', '$size']],
  [{ tags: { $elemMatch: 'a' } }, ['tags', '$elemMatch']],
  [{ tags: { $elemMatch: {} } }, ['tags', '$elemMatch']],
  [{ status: { $regex: '(' } }, ['status', '$regex']],
  [{ status: { $options: 'i' } }, ['status', '$options']],
  [{ status: { $regex: 'open', $options: 'g' } }, ['status', '$options']],
  [{ '': 'open' }, ['']],
  [{ constructor: 'open' }, ['constructor']],
  [{ 'owner..name': 'Ada' }, ['owner..name']],
  [{ ownerId: 'id-${user.id}' }, ['ownerId']],
  [{ ownerId: '${usr.id}' }, ['ownerId']],
  [{ ownerId: '${activeTeamId.id}' }, ['ownerId']],
];

describe('roleConditionProblems', () => {
  it.each(SUPPORTED)('accepts %j, which the engine matches', (conditions) => {
    expect(roleConditionProblems(conditions)).toEqual([]);
    expect(allowing(conditions).theRow).toBe(true);
    expect(denying(conditions).theRow).toBe(false);
  });

  it.each(UNSUPPORTED)('refuses %j, naming where', (conditions, path) => {
    expect(roleConditionProblems(conditions).map((problem) => problem.path)).toEqual([path]);
  });

  it.each(['${user.email}', '${scope.teamIds}'])(
    'refuses %s, which not every ability the API builds can resolve',
    (placeholder) => {
      expect(roleConditionProblems({ ownerId: { $in: [placeholder] } })).toMatchObject([
        { path: ['ownerId', '$in', 0] },
      ]);
    },
  );

  it('reports every problem, not the first', () => {
    expect(roleConditionProblems({ $or: [], status: { $foo: 1 } })).toHaveLength(2);
  });

  it('refuses conditions nested without end', () => {
    let conditions: Conditions = { name: 'Ada' };
    for (let depth = 0; depth < 5_000; depth++) conditions = { items: { $elemMatch: conditions } };

    expect(roleConditionProblems(conditions)).toHaveLength(1);
  });

  it('accepts every rule the system roles are installed with', () => {
    const conditions = Object.values(SYSTEM_ROLE_PERMISSIONS)
      .flat()
      .flatMap((rule) => rule.conditions ?? []);

    expect(conditions).not.toHaveLength(0);
    expect(conditions.flatMap(roleConditionProblems)).toEqual([]);
  });
});

describe('a stored rule the engine cannot evaluate', () => {
  it.each(UNSUPPORTED)('denies everything it is about when it is a deny: %j', (conditions) => {
    expect(denying(conditions)).toEqual({ aSession: false, theRow: false });
  });

  it.each(UNSUPPORTED)('grants nothing when it is an allow: %j', (conditions) => {
    expect(allowing(conditions)).toEqual({ aSession: false, theRow: false });
  });

  it('leaves the other rules alone', () => {
    const ability = defineAbilitiesFromPermissions([
      { action: 'manage', subject: 'all' },
      { action: 'read', subject: 'Session', conditions: { $or: [] }, inverted: true },
    ]);

    expect(ability.can('read', 'Session')).toBe(false);
    expect(ability.can('update', 'Session')).toBe(true);
    expect(ability.can('read', 'Project')).toBe(true);
  });

  it('denies only the fields a field-level deny names', () => {
    const ability = defineAbilitiesFromPermissions([
      { action: 'read', subject: 'Session' },
      {
        action: 'read',
        subject: 'Session',
        fields: ['cost'],
        conditions: { $or: [] },
        inverted: true,
      },
    ]);

    expect(ability.can('read', 'Session', 'cost')).toBe(false);
    expect(ability.can('read', 'Session', 'title')).toBe(true);
  });
});

describe('a placeholder the context cannot resolve', () => {
  it.each([
    ['a field the principal does not carry', { ownerId: { $ne: '${user.email}' } }],
    ['a scope the ability was not given', { teamId: { $in: '${scope.teamIds}' } }],
  ])('switches off neither a deny nor a limit: %s', (_why, conditions) => {
    expect(denying(conditions)).toEqual({ aSession: false, theRow: false });
    expect(allowing(conditions)).toEqual({ aSession: false, theRow: false });
  });

  it('still answers a client that builds an ability with no context at the type level', () => {
    const conditions = { organizationId: '${activeOrganizationId}' };

    expect(allowing(conditions, {}).aSession).toBe(true);
    expect(denying(conditions, {}).aSession).toBe(true);
  });
});
