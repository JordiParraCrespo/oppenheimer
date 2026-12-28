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

const NAMED_IN = /-(errors\.factory|error\.util)\.ts$/;

/** An entry the raising code is handed and cannot name: GitHub's own refusal. */
const PLAIN_BY_DESIGN = ['pull-requests/application/app-address.policy.ts app.error'];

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
    // Parsing every file of the API outlasts the test's time on a busy machine.
    const raisers = ['AppError', ...Object.keys(RAISES_FOR_ITS_CALLER), ...UPLOAD_REFUSALS];
    for (const file of FILES) {
      const text = readFileSync(file, 'utf8');
      if (!raisers.some((name) => text.includes(name))) continue;
      const own = ADOPTED[moduleOf(file)] ?? moduleOf(file);
      for (const raised of plainRaisesIn(text)) {
        const owner = catalogs.get(raised.split('.')[0])?.module;
        if (!owner || owner === own) plain.push(`${relative(SRC, file)} ${raised}`);
      }
    }
    expect(plain.sort()).toEqual(PLAIN_BY_DESIGN);
  });

  // Regression: a helper was handed its entry by a condition, by the bare key or by a constant, and
  // went by, since only `XErrors.KEY` was read.
  it.each([
    ['requireFound(row, HostErrors.GONE)', ['HostErrors.GONE']],
    [
      'requireFound(row, isRun ? RunErrors.GONE : HostErrors.GONE)',
      ['RunErrors.GONE', 'HostErrors.GONE'],
    ],
    ['requireFound(row, NOT_FOUND)', ['NOT_FOUND']],
    [
      'const missing = isRun ? RunErrors.GONE : HostErrors.GONE;\nrequireFound(row, missing)',
      ['RunErrors.GONE', 'HostErrors.GONE'],
    ],
    ['new AppError(HostErrors.GONE)', ['HostErrors.GONE']],
    [
      'uploadInterceptor({ tooLarge: HostErrors.TOO_LARGE, missing: NO_FILE })',
      ['HostErrors.TOO_LARGE', 'NO_FILE'],
    ],
    [
      'const missing = HostErrors.NO_FILE;\nuploadInterceptor({ tooLarge: HostTooLargeError, missing })',
      ['HostErrors.NO_FILE'],
    ],
    ['requireFound(row, isRun ? GONE : LOST)', ['GONE', 'LOST']],
    [
      'const missing = HostErrors.GONE;\nrequireFound(row, isRun ? missing : RunGoneError)',
      ['HostErrors.GONE'],
    ],
    ['uploadInterceptor({ tooLarge: isBig ? TOO_LARGE : HostTooLargeError })', ['TOO_LARGE']],
    ['requireFound(row, HostGoneError)', []],
    ['const missing = isRun ? RunGoneError : HostGoneError;\nrequireFound(row, missing)', []],
  ])('finds the entries that %s raises plainly', (text, raised) => {
    expect(plainRaisesIn(text)).toEqual(raised);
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

/** The entries that a file raises as a plain `AppError`, in order. */
function plainRaisesIn(text: string): string[] {
  const raised: string[] = [];
  const visit = (node: ts.Node): void => {
    raised.push(...plainlyRaised(node));
    ts.forEachChild(node, visit);
  };
  visit(ts.createSourceFile('raises.ts', text, ts.ScriptTarget.Latest, true));
  return raised;
}

/**
 * What a plain raise names: `XErrors.KEY`, or the expression that chose it. A helper
 * handed a class, or anything but a catalog entry, is not one.
 */
function plainlyRaised(node: ts.Node): string[] {
  if (ts.isPropertyAssignment(node) && UPLOAD_REFUSALS.has(node.name.getText())) {
    return entriesIn(node.initializer);
  }
  if (ts.isShorthandPropertyAssignment(node) && UPLOAD_REFUSALS.has(node.name.text)) {
    return entriesIn(node.name);
  }
  if (!ts.isNewExpression(node) && !ts.isCallExpression(node)) return [];
  const raiser = node.expression.getText();
  const given = node.arguments ?? [];
  if (raiser === 'AppError') return given.slice(0, 1).map((entry) => entry.getText());
  const position = RAISES_FOR_ITS_CALLER[raiser];
  return position === undefined ? [] : entriesIn(given[position]);
}

/**
 * The entries of an expression: by their catalog, by the bare key taken out of it, or held in a
 * constant. A condition has those of both its answers.
 */
function entriesIn(node: ts.Expression | undefined): string[] {
  if (node && ts.isConditionalExpression(node)) {
    return [node.whenTrue, node.whenFalse].flatMap(entriesIn);
  }
  const named = node?.getText().match(/\b\w+Errors\.\w+|^[A-Z][A-Z\d_]+$/g) ?? [];
  if (named.length > 0 || !node || !ts.isIdentifier(node)) return named;
  return entriesIn(constantNamed(node.text, node.getSourceFile()));
}

/** What the constant of a file with this name was given. */
function constantNamed(name: string, within: ts.Node): ts.Expression | undefined {
  if (ts.isVariableDeclaration(within) && within.name.getText() === name) return within.initializer;
  return ts.forEachChild(within, (child) => constantNamed(name, child));
}
