import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { PERMISSION_GROUPS } from '@oppenheimer/shared';
import { describe, expect, it } from 'vitest';
import {
  fixtureController,
  type ScopeDeclaration,
  scanFixture,
  scanRoutes,
  withoutComments,
} from './route-scopes';
import inventory from './route-scopes.inventory.json';

/**
 * Every route, and what a scoped credential (an API token, an OAuth grant)
 * needs to call it: the scopes in `@RequireScopes`, `any` for
 * `@AllowAnyScope()`, or `session-only` for a route that declares neither and
 * so refuses every token (`TOKEN_006`).
 *
 * A route on the wrong scope hands a credential more reach than its holder
 * meant to grant, and is invisible in a diff: a decorator line changes, or a
 * new route arrives without one. So the whole map is written down in
 * `route-scopes.inventory.json` and checked against the source both ways; a
 * change to it is a change a reviewer sees. The textual scan is
 * `route-scopes.ts`, and it fails closed: a declaration it cannot read for
 * certain fails this spec instead of being counted as `session-only`.
 * `ScopesGuard`'s behaviour is its own spec.
 */

const SRC = resolve(__dirname, '..');

const { routes, unreadable } = scanRoutes();
const declared = Object.fromEntries(routes.map((route) => [route.route, route.scopes]));
const expected = inventory as Record<string, ScopeDeclaration>;
const levels = PERMISSION_GROUPS.flatMap((group) => Object.values(group.levels));
const catalog = new Set<string>(levels.map((level) => level.scope));

/**
 * Routes any credential may call, and why that exposes nothing a scope should
 * guard (the caller's own identity or work, or
 * what an anonymous caller already gets).
 */
const ANY_SCOPE: Record<string, string> = {
  'GET /v1/me/credential': 'describes the credential presenting it, and nothing else',
  'GET /v1/health/capabilities': 'served to anonymous callers; the login page reads it',
  'GET /v1/feature-flags': "the caller's own evaluated flags, which every client reads",
  'GET /v1/events': "the caller's own workspace change feed, filtered by what they may read",
  'DELETE /v1/hosts/self': "a host's own credential unpairing that host, and only it",
  'GET /v1/hosts/self/images/:commandId': 'a host fetching an image for its own command',
  'GET /v1/hosts/self/bots/:botId/home': 'a host fetching the home of a bot that works on it',
  'PUT /v1/hosts/self/bots/:botId/home': 'a host keeping the home of a bot that works on it',
  'POST /v1/shared-artifacts/lookup':
    'a public link: the page is already served to anyone who has the address, credential or not',
};

/**
 * Writes (by verb) that a read scope is enough for, and why they change
 * nothing the scope would protect.
 */
const WRITE_ON_READ: Record<string, string> = {
  'POST /v1/automations/trigger-preview': 'computes when a trigger would fire; stores nothing',
  'POST /v1/organizations/check-slug': 'asks whether a slug is free; a read with a body',
  'POST /v1/organizations/:id/set-active':
    "switches the caller's own session, not the organization",
  'POST /v1/workspaces/:id/set-active': "switches the caller's own session, not the workspace",
  'POST /v1/shared-sessions/lookup':
    'reads the session a share names; a POST only so the address stays out of API paths',
  'POST /v1/inbox/marks/lookup':
    "reads the caller's own marks on the keys it names; a POST only because the keys are many",
};

/**
 * Routes whose `@CheckPolicies` asks for a rule their scope does not list in the
 * catalog, and what that means for the person who grants the scope.
 */
const BEYOND_ITS_SCOPE: Record<string, string> = {
  'POST /v1/organizations/:orgId/members': 'also asks for a platform admin, whatever the scope',
  'POST /v1/organizations/:orgId/leave': 'whoever may read the members may leave',
  'GET /v1/users': 'asks for "manage User"; users:read lists "read User"',
  'GET /v1/users/:userId/roles': 'asks for "manage User"; roles:read lists "read Role"',
  'GET /v1/users/:userId/roles/page': 'asks for "manage User"; roles:read lists "read Role"',
  'PUT /v1/users/:userId/roles': 'asks for "manage User"; roles:write lists writes of a Role',
  'PUT /v1/sessions/:id/attention/:spanId': "the caller's own time on a session they may read",
  'PUT /v1/sessions/:id/mute': "the caller's own mute of a session they may read",
};

/** Routes that take an organization's id and do not hold a restricted token to it, and why. */
const ANY_ORGANIZATION: Record<string, string> = {
  'GET /v1/feature-flags/admin/:key/evaluate':
    'a platform admin asking what a flag answers for someone; it reads nothing of the organization',
};

const sourceOf = (file: string) => withoutComments(readFileSync(resolve(SRC, file), 'utf8'));

/**
 * Whether a route checks a policy that none of its scopes lists. The policies are read from
 * its file, since a controller that checks any holds one route; none found counts as a yes.
 */
function checksBeyondItsScope({ checksPolicies, file, scopes }: (typeof routes)[number]): boolean {
  if (!checksPolicies || !Array.isArray(scopes)) return false;
  const listed = levels
    .filter((level) => scopes.includes(level.scope))
    .flatMap((level) => level.policies);
  const checked = [...sourceOf(file).matchAll(/\{\s*action: '(\w+)',\s*subject: '(\w+)',?\s*\}/g)];
  const isListed = (action: string, subject: string) =>
    listed.some((rule) => rule.subject === subject && [action, 'manage'].includes(rule.action));
  return checked.length === 0 || checked.some(([, action, subject]) => !isListed(action, subject));
}

const { paths, components } = JSON.parse(readFileSync(resolve(SRC, '../openapi.json'), 'utf8'));

/** Whether a route takes an organization's id, in its path, its query or its body. */
function takesAnOrganization(route: string): boolean {
  const [verb, path] = route.split(' ');
  if (/^\/v1\/organizations\/:|:(orgId|organizationId)\b/.test(path)) return true;
  const documented = paths[`/api${path.replaceAll(/:(\w+)/g, '{$1}')}`]?.[verb.toLowerCase()];
  const body = documented?.requestBody?.content['application/json']?.schema.$ref?.split('/').at(-1);
  const fromQuery = (documented?.parameters ?? []).map(({ name }: { name: string }) => name);
  const fromBody = Object.keys(components.schemas[body]?.properties ?? {});
  return [...fromQuery, ...fromBody].includes('organizationId');
}

describe('route scope coverage', () => {
  it('finds the routes to check', () => {
    // A scan that silently matched nothing would pass every assertion below.
    expect(routes.length).toBeGreaterThan(150);
  });

  it('reads every route declaration for certain', () => {
    expect(unreadable).toEqual([]);
  });

  it('declares each route once', () => {
    const keys = routes.map((route) => route.route);
    expect(keys.filter((key, index) => keys.indexOf(key) !== index)).toEqual([]);
  });

  it('matches the committed inventory, route for route', () => {
    // Both directions: a new route needs an entry, a removed one loses it, and
    // a changed decorator changes the file a reviewer reads.
    expect(declared).toEqual(expected);
  });

  it('names only scopes the catalog defines', () => {
    const unknown = routes.flatMap((route) =>
      Array.isArray(route.scopes)
        ? route.scopes
            .filter((scope) => !catalog.has(scope))
            .map((scope) => `${route.route}: ${scope}`)
        : [],
    );
    expect(unknown).toEqual([]);
  });

  it('never both requires scopes and allows any scope on one route', () => {
    expect(routes.filter((route) => route.contradictory).map((route) => route.route)).toEqual([]);
  });

  it('allows any scope only where the ledger says why', () => {
    const open = routes.filter((route) => route.scopes === 'any').map((route) => route.route);
    expect(open.sort()).toEqual(Object.keys(ANY_SCOPE).sort());
  });

  it('asks a write scope of every write, unless the ledger says why not', () => {
    const readOnly = routes
      .filter(
        (route) =>
          !route.route.startsWith('GET ') &&
          Array.isArray(route.scopes) &&
          route.scopes.every((scope) => scope.endsWith(':read')),
      )
      .map((route) => route.route);
    expect(readOnly.sort()).toEqual(Object.keys(WRITE_ON_READ).sort());
  });

  it('never asks a write scope of a read', () => {
    const overAsked = routes
      .filter(
        (route) =>
          route.route.startsWith('GET ') &&
          Array.isArray(route.scopes) &&
          route.scopes.some((scope) => scope.endsWith(':write')),
      )
      .map((route) => route.route);
    expect(overAsked).toEqual([]);
  });

  it('lists under a scope every policy its routes check, unless the ledger says why not', () => {
    const beyond = routes.filter(checksBeyondItsScope).map((route) => route.route);
    expect(
      beyond.sort(),
      "Add the policy to the scope's entry in packages/shared/src/scopes/<module>.scopes.ts, or ask the scope that lists it (scopes-and-credentials.md#The catalog is the single source of truth)",
    ).toEqual(Object.keys(BEYOND_ITS_SCOPE).sort());
  });

  // What breaks this: a token held to one organization reads or writes another.
  it('holds a restricted token to the organization a route takes, unless the ledger says why not', () => {
    const undeclared = routes
      .filter(
        ({ route, file }) =>
          takesAnOrganization(route) && !sourceOf(file).includes('@OrganizationScoped('),
      )
      .map((route) => route.route);
    expect(
      undeclared.sort(),
      'Add @OrganizationScoped with the parameter that holds the organization (scopes-and-credentials.md#Protecting an endpoint)',
    ).toEqual(Object.keys(ANY_ORGANIZATION).sort());
  });
});

describe('the route scan', () => {
  const scan = scanFixture;
  const controller = fixtureController;

  it('reads a decorator whose arguments span lines, and a class version', () => {
    const { routes, unreadable } = scan({
      'things.http.controller.ts': controller(
        [
          "  @Post(':id')",
          '  @RequireScopes(',
          "    'things:write',",
          "    'things:read',",
          '  )',
          "  // @Get('commented-out') is not a route",
          '  update() {}',
        ].join('\n'),
        "@Controller('things')\n@Version('2')",
      ),
    });

    expect(unreadable).toEqual([]);
    expect(routes.map((route) => [route.route, route.scopes])).toEqual([
      ['POST /v2/things/:id', ['things:write', 'things:read']],
    ]);
  });

  it.each([
    ['a template-literal path', `  @Get(\`\${PREFIX}/x\`)\n  find() {}`, 'is not literal'],
    [
      'a scope held in a constant',
      '  @Get()\n  @RequireScopes(SCOPE)\n  find() {}',
      'is not literal',
    ],
    ['a version held in a constant', '  @Get()\n  @Version(V)\n  find() {}', 'is not literal'],
    [
      'a route decorator it cannot pin to a method',
      '  @Get()\n  get thing() { return 1; }',
      'read on a method',
    ],
  ])('fails closed on %s instead of calling it session-only', (_case, body, reason) => {
    const { routes, unreadable } = scan({ 'things.http.controller.ts': controller(body) });

    expect(routes.filter((route) => route.scopes === 'session-only')).toEqual([]);
    expect(unreadable).toEqual([expect.stringContaining(reason)]);
  });

  it('fails closed on a second class in a controller file', () => {
    const { unreadable } = scan({
      'things.http.controller.ts': `${controller('  @Get()\n  find() {}')}export class Other {}\n`,
    });

    expect(unreadable).toEqual([expect.stringContaining('2 classes')]);
  });

  it('fails closed on a controller in a file it would not otherwise open', () => {
    const { unreadable } = scan({ 'things.ts': controller('  @Get()\n  find() {}') });

    expect(unreadable).toEqual([expect.stringContaining('outside a *.controller.ts file')]);
  });
});
