import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import {
  AllExceptionsFilter,
  AppError,
  type ErrorDefinition,
  type NamedAppErrorClass,
} from '@oppenheimer/backend-core';
import ts from 'typescript';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

/**
 * A module names each catalog entry it raises as a class (`*-errors.factory.ts`, or the
 * Better Auth fold a façade keeps), and raises the class, not the entry. Three things
 * can go wrong without a compile error: a class that renders another problem than its
 * entry, a catalog with no classes, and a handler that goes back to a plain `AppError`,
 * so `instanceof` misses it and the log calls it `AppError`.
 */

const SRC = resolve(__dirname, '..');

function filesUnder(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) return entry.name === '__tests__' ? [] : filesUnder(path);
    return path.endsWith('.ts') && !path.endsWith('.spec.ts') ? [path] : [];
  });
}

const FILES = filesUnder(SRC);
const moduleOf = (file: string) => relative(SRC, file).split('/')[0];

/** A module that raises another module's catalog as its own: the bots' chat is half of the bots. */
const ADOPTED: Readonly<Record<string, string>> = { 'bots-chat': 'bots' };

const NAMED_IN =
  /(-errors\.factory|admin-error\.util|organization-error\.util|profile-error\.mapper)\.ts$/;

/**
 * Handlers still on the plain form, because the hexagon-audit eval plants its violations
 * on their exact lines (`.agents/routines/evals/hexagon-audit/plant.mjs`). A handler
 * leaves this list with the change that moves its anchor.
 */
const PLAIN_FOR_THE_AUDIT_EVAL = [
  'hosts/commands/rename-host/rename-host.command-handler.ts HostErrors.NOT_FOUND',
  'users/commands/delete-user/delete-user.command-handler.ts UserErrors.NOT_FOUND',
  'users/commands/update-user/update-user.command-handler.ts UserErrors.NOT_FOUND',
  'users/queries/find-user-by-id/find-user-by-id.query-handler.ts UserErrors.NOT_FOUND',
];

/** An entry the raising code is handed and cannot name: GitHub's own refusal, and a default. */
const PLAIN_BY_DESIGN = [
  'auth/infrastructure/better-auth.util.ts definition',
  'pull-requests/application/app-address.policy.ts app.error',
];

type Catalog = Readonly<Record<string, ErrorDefinition>>;

async function exportsOf(file: string): Promise<[string, unknown][]> {
  return Object.entries((await import(file)) as Record<string, unknown>);
}

/** Every `*Errors` catalog by its name, and the module that owns it. */
const catalogs = new Map<string, { module: string; entries: Catalog }>();
const classes: { file: string; exportName: string; Named: NamedAppErrorClass }[] = [];

beforeAll(async () => {
  vi.useFakeTimers({ now: new Date('2026-01-01T00:00:00Z'), toFake: ['Date'] });
  for (const file of FILES.filter((path) => path.endsWith('.errors.ts'))) {
    for (const [name, value] of await exportsOf(file)) {
      if (/Errors$/.test(name)) {
        catalogs.set(name, { module: moduleOf(file), entries: value as Catalog });
      }
    }
  }
  for (const file of FILES.filter((path) => NAMED_IN.test(path))) {
    for (const [exportName, value] of await exportsOf(file)) {
      if (/^[A-Z]\w*[a-z]Error$/.test(exportName)) {
        classes.push({ file, exportName, Named: value as NamedAppErrorClass });
      }
    }
  }
}, 60_000);
afterAll(() => {
  vi.useRealTimers();
});

const problemOf = (error: unknown) =>
  new AllExceptionsFilter().toProblemDetails(error, { instance: '/api/v1/things' });

describe('named errors', () => {
  it('finds the catalogs and the classes, so nothing below passes by matching nothing', () => {
    expect(catalogs.size).toBeGreaterThan(25);
    expect(classes.length).toBeGreaterThan(250);
  });

  it('renders each class as the problem its own catalog entry renders, options included', () => {
    const options = {
      detail: 'this time',
      extensions: { upstreamCode: 'X_1' },
      cause: new Error('underneath'),
      retryAfterSeconds: 30,
    };
    for (const { file, exportName, Named } of classes) {
      const owner = ADOPTED[moduleOf(file)] ?? moduleOf(file);
      const entries = [...catalogs.values()].find(({ module }) => module === owner)?.entries ?? {};
      const [key, entry] =
        Object.entries(entries).find(([, { code }]) => code === new Named().code) ?? [];
      if (!key || !entry) throw new Error(`${exportName} is of no entry of the ${owner} catalog`);
      const error = new Named(options);
      const plain = new AppError(entry, options);

      expect(Named.name, file).toBe(exportName);
      expect(error.name).toBe(exportName);
      expect(exportName.toLowerCase()).toContain(key.replaceAll('_', '').toLowerCase());
      expect(error.getStatus()).toBe(entry.httpStatus);
      expect(error.message).toBe(plain.message);
      expect(error.cause).toBe(options.cause);
      expect(error.retryAfterSeconds).toBe(30);
      expect(error.getResponse()).toEqual(plain.getResponse());
      expect(problemOf(error)).toEqual(problemOf(plain));
      expect(problemOf(new Named())).toEqual(problemOf(new AppError(entry)));
    }
  });

  it('names a class for every entry of every catalog', () => {
    const named = new Set(
      FILES.filter((path) => NAMED_IN.test(path)).flatMap((path) =>
        [...readFileSync(path, 'utf8').matchAll(/namedCatalogErrors\('\w+', (\w+)\)/g)].map(
          ([, catalog]) => catalog,
        ),
      ),
    );

    expect([...catalogs.keys()].filter((name) => !named.has(name))).toEqual([]);
  });

  it('raises a plain AppError only for a code another module owns', () => {
    const plain: string[] = [];
    for (const file of FILES) {
      const source = ts.createSourceFile(
        file,
        readFileSync(file, 'utf8'),
        ts.ScriptTarget.Latest,
        true,
      );
      const own = ADOPTED[moduleOf(file)] ?? moduleOf(file);
      const visit = (node: ts.Node): void => {
        const raised = plainlyRaised(node);
        const owner = raised && catalogs.get(raised.split('.')[0])?.module;
        if (raised && (!owner || owner === own)) plain.push(`${relative(SRC, file)} ${raised}`);
        ts.forEachChild(node, visit);
      };
      visit(source);
    }
    expect(plain.sort()).toEqual([...PLAIN_FOR_THE_AUDIT_EVAL, ...PLAIN_BY_DESIGN].sort());
  });
});

/** Where a helper that raises for its caller takes the class, by argument position. */
const RAISES_FOR_ITS_CALLER: Record<string, number> = {
  requireFound: 1,
  UpstreamLimiter: 1,
  upstreamRateLimited: 0,
  appErrorOf: 0,
};

/** The options of the shared upload interceptor that take one. */
const UPLOAD_REFUSALS = new Set(['tooLarge', 'missing']);

/**
 * What a plain raise names: `XErrors.KEY`, or the expression that chose it. A helper
 * handed a class, or anything but a catalog entry, is not one.
 */
function plainlyRaised(node: ts.Node): string | null {
  if (ts.isPropertyAssignment(node) && UPLOAD_REFUSALS.has(node.name.getText())) {
    return entryIn(node.initializer);
  }
  if (!ts.isNewExpression(node) && !ts.isCallExpression(node)) return null;
  const raiser = node.expression.getText();
  if (raiser === 'AppError') return node.arguments?.[0]?.getText() ?? null;
  const position = RAISES_FOR_ITS_CALLER[raiser];
  return position === undefined ? null : entryIn(node.arguments?.[position]);
}

function entryIn(node: ts.Expression | undefined): string | null {
  const text = node?.getText() ?? '';
  return /^\w+Errors\.\w+$/.test(text) ? text : null;
}
