import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { operationIdFor } from '../openapi-document';
import { raisedNames } from './raised-errors.spec-support';

/**
 * What a route tells the people who call it, read from the committed
 * `openapi.json` (CI holds that file to the code). Four things go wrong
 * without anything failing: no sentence on what the route does, a success
 * status Nest does not answer, no refusal on a route that takes an id, and no
 * code for an error its own use case raises.
 *
 * The last reads the slice's controller and handler, where most refusals are
 * raised. An error thrown deeper (a policy, a repository) is not seen here.
 */

const SRC = resolve(__dirname, '..');

/** An id in the path, and no refusal but the guards': the reason it has none. */
const NOTHING_TO_REFUSE: Readonly<Record<string, string>> = {
  removeGmailConnection: 'removing a connection that is not there succeeds',
  removeGoogleCalendarConnection: 'removing a connection that is not there succeeds',
};

/** An error the use case raises that this route cannot reach: `operationId CODE`, and why. */
const NOT_REACHED: Readonly<Record<string, string>> = {
  'deleteUser USER_003': 'the route sends no confirmation; `DELETE /profile` does',
};

interface Operation {
  readonly operationId?: string;
  readonly description?: string;
  readonly responses?: Readonly<Record<string, { readonly description?: string }>>;
}
interface Document {
  readonly paths: Readonly<Record<string, Readonly<Record<string, Operation>>>>;
}

const operationsOf = (document: Document) =>
  Object.entries(document.paths).flatMap(([path, methods]) =>
    Object.entries(methods).flatMap(([method, operation]) =>
      operation.operationId ? [{ ...operation, id: operation.operationId, method, path }] : [],
    ),
  );

const undescribed = (document: Document) =>
  operationsOf(document)
    .filter((operation) => !operation.description?.trim())
    .map(({ id }) => id);

/** The guards answer 401 and 403 on every route, so those say nothing of this one. */
const idRoutesWithoutRefusal = (document: Document) =>
  operationsOf(document)
    .filter(({ path }) => path.includes('{'))
    .filter(
      ({ responses = {} }) => !Object.keys(responses).some((status) => /^4(?!01|03)/.test(status)),
    )
    .map(({ id }) => id);

/** Each error class and catalog entry a source names, by the code it answers. */
type Codes = ReadonlyMap<string, string>;

/** `*Errors` catalogs, and the classes a factory or a façade's fold names from them. */
function errorCodes(sources: readonly string[]): Codes {
  const codes = new Map<string, string>();
  for (const source of sources) {
    for (const [, catalog, body] of source.matchAll(
      /export const (\w+Errors)\b[^=]*= \{([\s\S]*?)\n\}/g,
    )) {
      for (const [, key, code] of body.matchAll(/(\w+): \{\s*code: '([A-Z][A-Z0-9_]*)'/g)) {
        codes.set(`${catalog}.${key}`, code);
      }
    }
  }
  for (const source of sources) {
    const catalogOf = new Map(
      [
        ...source.matchAll(
          /const \{ classes(?:: (\w+))?[^}]*\} = namedCatalogErrors\(\s*'\w+',\s*(\w+)/g,
        ),
      ].map(([, alias, catalog]) => [alias ?? 'classes', catalog]),
    );
    // A façade re-exports its classes under a name of their own, and picks from that.
    for (const [, alias, from] of source.matchAll(/export const (\w+) = (\w+);/g)) {
      const catalog = catalogOf.get(from);
      if (catalog) catalogOf.set(alias, catalog);
    }
    for (const [, name, from, key] of source.matchAll(/export const (\w+Error) = (\w+)\.(\w+);/g)) {
      const code = codes.get(`${catalogOf.get(from)}.${key}`);
      if (code) codes.set(name, code);
    }
  }
  return codes;
}

/** The codes a slice raises itself, its files read one by one. */
const raisedBy = (sources: readonly string[], codes: Codes) => [
  ...new Set(sources.flatMap(raisedNames).flatMap((name) => codes.get(name) ?? [])),
];

/** Nest answers 201 to a POST and 200 to the rest, unless `@HttpCode` or the response itself says. */
function answersAnotherStatus(method: string, operation: Operation, controller: string): boolean {
  if (/@HttpCode\(|@Res\(/.test(controller)) return false;
  return !operation.responses?.[method === 'post' ? '201' : '200'];
}

const undocumented = (operation: Operation, raised: readonly string[]) => {
  const documented = Object.values(operation.responses ?? {})
    .map((response) => response.description ?? '')
    .join('\n');
  return raised.filter((code) => !new RegExp(`\\b${code}\\b`).test(documented));
};

function filesUnder(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) return entry.name === '__tests__' ? [] : filesUnder(path);
    return path.endsWith('.ts') ? [path] : [];
  });
}

const FILES = filesUnder(SRC);
const read = (file: string) => readFileSync(file, 'utf8');
const DOCUMENT = JSON.parse(read(join(SRC, '../openapi.json'))) as Document;
const CODES = errorCodes([
  ...FILES.map(read),
  // `TENANT_001` is the authz kernel's.
  read(resolve(SRC, '../../../packages/backend/authz/src/scope/tenant-scope.ts')),
]);

/** Every use case reached over HTTP: its operation's id, and its controller and handler. */
const SLICES = FILES.filter((file) => file.endsWith('.http.controller.ts')).map((file) => {
  // A use case's controller holds one route, so the class alone names the operation.
  const [, controller] = read(file).match(/export class (\w+HttpController)\b/) ?? ['', ''];
  const siblings = FILES.filter(
    (other) => dirname(other) === dirname(file) && /(handler|http\.controller)\.ts$/.test(other),
  );
  return {
    id: operationIdFor(controller, ''),
    controller: read(file),
    sources: siblings.map(read),
  };
});

describe('what a route documents', () => {
  it('says what every operation does', () => {
    expect(undescribed(DOCUMENT)).toEqual([]);
  });

  it('gives the status a route that sets none answers', () => {
    const operations = new Map(
      operationsOf(DOCUMENT).map((operation) => [operation.id, operation]),
    );
    const wrong = SLICES.filter(({ id, controller }) => {
      const operation = operations.get(id);
      return operation && answersAnotherStatus(operation.method, operation, controller);
    });
    expect(wrong.map(({ id }) => id)).toEqual([]);
  });

  it('names what a route that takes an id can refuse, or is listed with why it refuses nothing', () => {
    expect(idRoutesWithoutRefusal(DOCUMENT).sort()).toEqual(Object.keys(NOTHING_TO_REFUSE).sort());
  });

  it('documents the code of every error the use case raises itself', () => {
    const operations = new Map(
      operationsOf(DOCUMENT).map((operation) => [operation.id, operation]),
    );
    const missing = SLICES.flatMap(({ id, sources }) => {
      const operation = operations.get(id);
      if (!operation) return [];
      return undocumented(operation, raisedBy(sources, CODES)).map((code) => `${id} ${code}`);
    });
    expect(missing.sort()).toEqual(Object.keys(NOT_REACHED).sort());
  });

  /**
   * Both check a routine's Slack channels through the query bus, so the check above cannot see
   * what the check refuses: an app whose token does not open, and a server with no key.
   */
  it.each(['resumeAutomation', 'updateBotRoutine'])(
    'names what checking a routine’s Slack channels refuses: %s',
    (id) => {
      const operation = operationsOf(DOCUMENT).find((candidate) => candidate.id === id);
      expect(operation).toBeDefined();
      expect(undocumented(operation ?? {}, ['SLACK_001', 'SLACK_003'])).toEqual([]);
    },
  );

  it('reads the slices and their errors, so an empty answer is not a blind one', () => {
    const operations = new Set(operationsOf(DOCUMENT).map(({ id }) => id));
    const unmatched = SLICES.filter(({ id }) => !operations.has(id)).map(({ id }) => id);
    // Kept out of the document: what a vendor calls, and one route that answers a file.
    expect(unmatched.sort()).toEqual(['findCloudFile', 'handleGithubWebhook', 'receiveSlackEvent']);
    expect(SLICES.flatMap(({ sources }) => raisedBy(sources, CODES)).length).toBeGreaterThan(300);
  });
});

describe('the checks themselves', () => {
  const route = (path: string, operation: Operation): Document => ({
    paths: { [path]: { get: operation } },
  });
  const REFUSES = { 200: {}, 401: {}, 403: {}, 404: { description: 'WIDGET_001 — Not found' } };

  it('tell a described operation from one with no sentence, or a blank one', () => {
    expect(undescribed(route('/w', { operationId: 'a', description: 'Lists them.' }))).toEqual([]);
    expect(undescribed(route('/w', { operationId: 'a' }))).toEqual(['a']);
    expect(undescribed(route('/w', { operationId: 'a', description: ' ' }))).toEqual(['a']);
  });

  it('hold a POST to 201 and the rest to 200, unless the controller sets the status', () => {
    const ok = { responses: { 200: {} } };
    expect(answersAnotherStatus('post', ok, '@Post()')).toBe(true);
    expect(answersAnotherStatus('post', { responses: { 201: {} } }, '@Post()')).toBe(false);
    expect(answersAnotherStatus('get', ok, '@Get()')).toBe(false);
    expect(answersAnotherStatus('post', ok, '@Post()\n@HttpCode(200)')).toBe(false);
  });

  it('ask a refusal of a route with an id, and take the guards’ own for none', () => {
    const guarded = { 200: {}, 401: {}, 403: {} };
    expect(
      idRoutesWithoutRefusal(route('/w/{id}', { operationId: 'a', responses: REFUSES })),
    ).toEqual([]);
    expect(
      idRoutesWithoutRefusal(route('/w/{id}', { operationId: 'a', responses: guarded })),
    ).toEqual(['a']);
    expect(idRoutesWithoutRefusal(route('/w', { operationId: 'a', responses: guarded }))).toEqual(
      [],
    );
  });

  it('follow a raised class, a raised entry and the tenant guard to their codes', () => {
    const codes = errorCodes([
      `export const WidgetErrors = {\n  NOT_FOUND: {\n    code: 'WIDGET_001',\n  },\n  FULL: {\n    code: 'WIDGET_002',\n  },\n} as const;`,
      `export const TenancyErrors = {\n  NO_ACTIVE_ORGANIZATION: {\n    code: 'TENANT_001',\n  },\n} as const;`,
      `const { classes } = namedCatalogErrors('Widget', WidgetErrors);\nexport const WidgetNotFoundError = classes.NOT_FOUND;\nexport const WIDGET_CLASSES = classes;\nexport const WidgetFullError = WIDGET_CLASSES.FULL;`,
    ]);
    const raised = raisedBy(
      [
        `import { WidgetNotFoundError } from './x';\nrequireTenant(scope);\nrequireFound(found, WidgetNotFoundError);\nthrow new WidgetFullError();`,
      ],
      codes,
    );

    expect(raised.sort()).toEqual(['TENANT_001', 'WIDGET_001', 'WIDGET_002']);
    expect(undocumented({ responses: REFUSES }, raised)).toEqual(
      ['WIDGET_002', 'TENANT_001'].sort(),
    );
    expect(undocumented({ responses: REFUSES }, ['WIDGET_001'])).toEqual([]);
    for (const line of [
      'throw new AppError(WidgetErrors.FULL);',
      'requireFound(await find(id), WidgetErrors.FULL);',
    ]) {
      expect(raisedBy([line], codes), line).toEqual(['WIDGET_002']);
    }
    expect(raisedBy([`if (error.code === WidgetErrors.FULL.code) return null;`], codes)).toEqual(
      [],
    );
    expect(raisedBy([`import { WidgetNotFoundError } from './x';`], codes)).toEqual([]);
  });
});
