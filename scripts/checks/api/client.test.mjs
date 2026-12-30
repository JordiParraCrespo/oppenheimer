/**
 * A stale API document or client fails, each named on its own; a current tree
 * passes; and the checkout is never written. The fixture is a small checkout
 * with stand-in generators that write where the real ones do, beside
 * themselves; the check itself runs the real ones.
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import {
  appendFileSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { EXIT } from '../../lib/check.mjs';
import { ran } from '../../lib/check-harness.mjs';
import { Checkout } from '../../lib/checkout.mjs';
import { ApiClient, apiClientProblems } from './client.mjs';

const SPEC = 'apps/api/openapi.json';
const GENERATOR = 'apps/api/dist/generate-openapi.js';
const CLIENT = 'packages/frontend/api-client';

const documentOf = (routes) => `
const { writeFileSync } = require('node:fs');
const { resolve } = require('node:path');
const document = { paths: ${JSON.stringify(routes)}, title: process.env.API_TITLE };
writeFileSync(resolve(__dirname, '../openapi.json'), JSON.stringify(document, null, 2) + '\\n');
`;

/** One file per route, so a new route is a new file. */
const CLIENT_GENERATOR = `
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
const { paths } = JSON.parse(readFileSync('../../../apps/api/openapi.json', 'utf8'));
rmSync('src/generated', { recursive: true, force: true });
mkdirSync('src/generated/routes', { recursive: true });
for (const path of paths) writeFileSync('src/generated/routes/' + path + '.gen.ts', path + '\\n');
writeFileSync('src/generated/index.ts', paths.join('\\n') + '\\n');
writeFileSync('src/index.ts', 'barrel of ' + paths.length + '\\n');
`;

function write(root, file, text) {
  mkdirSync(dirname(join(root, file)), { recursive: true });
  writeFileSync(join(root, file), text);
}

/** A checkout whose document and client are current and in git. */
function checkout(t) {
  const root = mkdtempSync(join(tmpdir(), 'check-api-client-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  write(root, 'biome.json', '{}');
  write(root, 'biome-plugins/rule.grit', '');
  write(root, 'node_modules/.keep', '');
  write(root, '.gitignore', 'dist/\nnode_modules/\n');
  write(root, 'apps/api/package.json', '{}');
  write(root, GENERATOR, documentOf(['hosts', 'sessions']));
  const scripts = { generate: 'node scripts/generate.mjs' };
  write(root, `${CLIENT}/package.json`, JSON.stringify({ scripts }));
  write(root, `${CLIENT}/openapi-ts.config.ts`, '');
  write(root, `${CLIENT}/tsconfig.json`, '{}');
  write(root, `${CLIENT}/scripts/generate.mjs`, CLIENT_GENERATOR);
  write(root, `${CLIENT}/src/configure.ts`, 'written by hand\n');
  execFileSync('node', [join(root, GENERATOR)]);
  execFileSync('node', ['scripts/generate.mjs'], { cwd: join(root, CLIENT) });
  execFileSync('git', ['init', '-q'], { cwd: root });
  execFileSync('git', ['add', '.'], { cwd: root });
  return root;
}

/** Every file outside `.git`, with its bytes. */
function snapshot(root) {
  return readdirSync(root, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && !join(entry.parentPath, '/').includes('/.git/'))
    .map((entry) => join(entry.parentPath, entry.name))
    .sort()
    .map((file) => [file, readFileSync(file, 'utf8')]);
}

/** The problems, after checking that finding them left the checkout alone. */
function problemsIn(root) {
  const before = snapshot(root);
  const problems = apiClientProblems(root);
  assert.deepEqual(snapshot(root), before, 'the check wrote to the checkout');
  return problems;
}

test('a current document and client pass', (t) => {
  assert.deepEqual(problemsIn(checkout(t)), []);
});

test('a stale document fails alone when the client is current', (t) => {
  const root = checkout(t);
  write(root, SPEC, readFileSync(join(root, SPEC), 'utf8').replace('sessions', 'session'));
  const problems = problemsIn(root);
  assert.equal(problems.length, 1);
  assert.match(problems[0], /^apps\/api\/openapi\.json: stale, line 4: .*"session"`.*"sessions"`/);
});

test('a stale client fails alone when the document is current', (t) => {
  const root = checkout(t);
  appendFileSync(join(root, CLIENT, 'src/generated/index.ts'), 'edited by hand\n');
  const problems = problemsIn(root);
  assert.equal(problems.length, 1);
  assert.match(problems[0], /api-client\/src\/generated\/index\.ts: stale, line 3/);
});

test('a stale barrel fails: it is generated outside the generated directory', (t) => {
  const root = checkout(t);
  write(root, `${CLIENT}/src/index.ts`, 'barrel of 1\n');
  assert.match(
    problemsIn(root).join('\n'),
    /^packages\/frontend\/api-client\/src\/index\.ts: stale/,
  );
});

test('a route added to the API fails the client too, though it matches the committed document', (t) => {
  const root = checkout(t);
  write(root, GENERATOR, documentOf(['bots', 'hosts', 'sessions']));
  const problems = problemsIn(root).map((p) => p.split(', ')[0]);
  assert.deepEqual(problems, [
    'apps/api/openapi.json: stale',
    `${CLIENT}/src/generated/index.ts: stale`,
    `${CLIENT}/src/generated/routes/bots.gen.ts: missing`,
    `${CLIENT}/src/index.ts: stale`,
  ]);
});

test('a file the generator no longer writes fails', (t) => {
  const root = checkout(t);
  write(root, `${CLIENT}/src/generated/routes/gone.gen.ts`, 'gone\n');
  assert.deepEqual(problemsIn(root), [
    `${CLIENT}/src/generated/routes/gone.gen.ts: no longer generated`,
  ]);
});

test('a generated file git does not have fails, though it is on disk', (t) => {
  const root = checkout(t);
  const file = `${CLIENT}/src/generated/routes/hosts.gen.ts`;
  execFileSync('git', ['rm', '-q', '--cached', file], { cwd: root });
  assert.deepEqual(problemsIn(root), [`${file}: generated but not in git`]);
});

test("the caller's environment does not decide the document", (t) => {
  const root = checkout(t);
  const { env } = process;
  env.API_TITLE = 'from the shell';
  t.after(() => delete env.API_TITLE);
  assert.deepEqual(problemsIn(root), []);
});

test('a generator that fails, or an API that is not built, is an error and never a pass', (t) => {
  const root = checkout(t);
  write(root, GENERATOR, "throw new Error('two handlers share a name')");
  assert.throws(() => apiClientProblems(root), /openapi\.json failed[\s\S]*share a name/);
  write(root, GENERATOR, '');
  assert.throws(() => apiClientProblems(root), /client failed/);
  rmSync(join(root, 'apps/api/dist'), { recursive: true });
  assert.throws(() => apiClientProblems(root), /build the API first/);
});

test('the command fails for a stale file, and says in words that a generator failed', async (t) => {
  const root = checkout(t);
  const check = new ApiClient(new Checkout(root));
  assert.equal((await ran(t, check)).code, EXIT.passed);
  write(root, `${CLIENT}/src/index.ts`, 'by hand\n');
  const stale = await ran(t, check);
  assert.equal(stale.code, EXIT.failed);
  assert.match(stale.err, /src\/index\.ts: stale[\s\S]*pnpm generate:api-client/);
  write(root, GENERATOR, "throw new Error('two handlers share a name')");
  const broken = await ran(t, check);
  assert.equal(broken.code, EXIT.couldNotRun);
  assert.match(broken.err, /share a name/);
});
