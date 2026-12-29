/**
 * The root `.env.example` is the documentation of every variable the API
 * reads, and lists nothing that nothing reads. Both directions drift silently:
 * an undocumented variable is a knob nobody knows exists, and a documented one
 * nothing reads is a knob an operator sets expecting it to do something.
 *
 * The API's reads are found in source: `process.env.X` and `process.env['X']`
 * in the API and the packages it runs (`packages/backend/*`, `auth`, `env`),
 * the env names a config section hands `parseEnv`, and the seed's
 * `seedPassword('X')`. The example is shared with other apps, so a variable
 * the API does not read must be claimed by one of them in `OTHER_READERS`,
 * and the claim is checked against that reader's source. Any of them can take
 * out the last read of one, so `pnpm check:dependency-map` runs this on every branch.
 */
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const REPO = dirname(dirname(fileURLToPath(import.meta.url)));
const API_SRC = join(REPO, 'apps/api/src');
const ENV_EXAMPLE = readFileSync(join(REPO, '.env.example'), 'utf8');

/**
 * Read by the API but not something to set: each with why it is not in the
 * example as an assignment.
 */
const INTERNAL = {
  OPENAPI_GENERATION: 'set by `pnpm generate:openapi` itself; the example says so in a comment',
};

/** Who else reads a variable the example lists, and where to find the read. */
const OTHER_READERS = [
  { pattern: /_IMAGE$/, reader: 'the compose files', directory: 'docker' },
  { pattern: /^VITE_/, reader: 'the web console', directory: 'apps/web/src' },
  { pattern: /^EXPO_PUBLIC_/, reader: 'the mobile app', directory: 'apps/mobile' },
  {
    pattern: /^SENTRY_(AUTH_TOKEN|ORG|WEB_PROJECT)$/,
    reader: 'the console build’s source-map upload',
    directory: 'apps/web',
  },
  { pattern: /^RUNNER_/, reader: 'the Go runner', directory: 'apps/runner' },
  {
    pattern: /^OPPENHEIMER_(CONSOLE_URL|UPDATE_URL|NO_BRIDGE|BENCH)$/,
    reader: 'the Electron app and release build',
    directory: 'apps/desktop',
  },
  { pattern: /^(OPPENHEIMER_|MCP_PORT$)/, reader: 'the MCP server', directory: 'apps/mcp/src' },
  {
    pattern: /^SCHEMA_TEST_DATABASE_URL$/,
    reader: 'the schema integration suite',
    directory: 'apps/api/src/__tests__',
  },
];

const SKIP_DIRECTORIES = new Set(['node_modules', 'dist', '__tests__', '.turbo']);

/** Production sources under `directory`; with `tests`, specs and `__tests__/` too. */
function sourceFiles(directory, extensions, tests = false) {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) {
      const skip = SKIP_DIRECTORIES.has(entry.name) && !(tests && entry.name === '__tests__');
      return skip ? [] : sourceFiles(path, extensions, tests);
    }
    return extensions.test(entry.name) && (tests || !entry.name.includes('.spec.')) ? [path] : [];
  });
}

function packageSources() {
  const backend = join(REPO, 'packages/backend');
  // One that `main` deleted leaves its `dist/` in a checkout that was built before.
  const inBackend = readdirSync(backend).map((name) => join(backend, name, 'src'));
  return [
    ...inBackend.filter((path) => existsSync(path)),
    join(REPO, 'packages/auth/src'),
    join(REPO, 'packages/env/src'),
  ];
}

function readsIn(file) {
  const source = readFileSync(file, 'utf8');
  const names = [
    ...source.matchAll(/process\.env\.([A-Z][A-Z0-9_]*)/g),
    ...source.matchAll(/process\.env\[\s*['"]([A-Z][A-Z0-9_]*)['"]\s*\]/g),
    ...source.matchAll(/seedPassword\(\s*'([A-Z][A-Z0-9_]*)'/g),
  ].map((match) => match[1]);
  // A config section's `parseEnv` map: `key: 'ENV_NAME'`.
  if (/\/config\/[^/]+\.config\.ts$/.test(file) && source.includes('parseEnv(')) {
    names.push(...[...source.matchAll(/:\s*'([A-Z][A-Z0-9]*_[A-Z0-9_]+|PORT)'/g)].map((m) => m[1]));
  }
  return names;
}

const apiReads = new Set(
  [API_SRC, ...packageSources()].flatMap((directory) =>
    sourceFiles(directory, /\.tsx?$/).flatMap(readsIn),
  ),
);

/** Assigned in the example, commented out (`# NAME=`) included: an optional one documented off. */
const declared = new Set(
  ENV_EXAMPLE.split('\n')
    .map((line) => /^#?\s*([A-Z][A-Z0-9_]*)=/.exec(line.trim())?.[1])
    .filter(Boolean),
);

test('there are reads and declarations to compare', () => {
  assert.ok(apiReads.size > 60, `${apiReads.size} reads`);
  assert.ok(declared.size > 80, `${declared.size} declared`);
});

test('every variable the API reads is declared in the root .env.example', () => {
  const undocumented = [...apiReads].filter((name) => !declared.has(name) && !(name in INTERNAL));
  assert.deepEqual(undocumented.sort(), []);
});

test('the internal ledger names only variables that are still read', () => {
  assert.deepEqual(
    Object.keys(INTERNAL).filter((name) => !apiReads.has(name)),
    [],
  );
});

test('.env.example lists nothing that neither the API nor a named reader uses', () => {
  const unread = [...declared].filter(
    (name) => !apiReads.has(name) && !OTHER_READERS.some(({ pattern }) => pattern.test(name)),
  );
  assert.deepEqual(unread.sort(), []);
});

// Regression: this ran for a change of the API alone, so the branch that took the last read out of the
// console was green, and `main` was not.
test('each variable of another reader is found in that reader’s source', () => {
  const claimed = [...declared].filter((name) => !apiReads.has(name));
  const unfounded = claimed.flatMap((name) => {
    const owner = OTHER_READERS.find(({ pattern }) => pattern.test(name));
    if (!owner) return [];
    const files = sourceFiles(
      join(REPO, owner.directory),
      /\.(tsx?|cjs|mjs|go|ya?ml)$|^Dockerfile/,
      true,
    );
    const read = files.some(
      (file) => !file.endsWith('.test.cjs') && readFileSync(file, 'utf8').includes(name),
    );
    return read ? [] : [`${name}: not found in ${owner.reader} (${owner.directory})`];
  });
  assert.deepEqual(unfounded, []);
});
