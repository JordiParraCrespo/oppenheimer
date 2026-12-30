/**
 * The dependency map, tested against packages made up for the purpose:
 * running it over the repository only says the map matches today, never that
 * a new or a dropped dependency is caught.
 */
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { checkDependencyMap, manifestIn } from './dependency-map.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../../..');

const SHARED = { name: '@oppenheimer/shared' };
const web = (groups) => ({ name: '@oppenheimer/web', ...groups });
const ON_SHARED = { '@oppenheimer/shared': 'workspace:*' };

test('a listed dependency is allowed, and tsconfig and npm packages need no entry', () => {
  const manifest = web({
    dependencies: { ...ON_SHARED, react: '^19.0.0' },
    devDependencies: { '@oppenheimer/tsconfig': 'workspace:*' },
  });
  assert.deepEqual(checkDependencyMap([SHARED, manifest], { shared: [], web: ['shared'] }), []);
});

test('a dependency the map does not list is reported, whatever group declares it', () => {
  for (const group of [
    'dependencies',
    'devDependencies',
    'optionalDependencies',
    'peerDependencies',
  ]) {
    const errors = checkDependencyMap([SHARED, web({ [group]: ON_SHARED })], {
      shared: [],
      web: [],
    });
    assert.equal(errors.length, 1, group);
    assert.match(errors[0], /^web now depends on shared, .*add "shared" under "web"/);
  }
});

test('a listed dependency nobody declares any more is reported', () => {
  const [error, ...rest] = checkDependencyMap([SHARED, web()], { shared: [], web: ['shared'] });
  assert.match(error, /lists web → shared.*delete it$/);
  assert.deepEqual(rest, []);
});

test('a new package joins the map, and a deleted one leaves it', () => {
  assert.match(checkDependencyMap([SHARED], {})[0], /^shared is not in/);
  assert.match(checkDependencyMap([], { shared: [] })[0], /names shared, .*delete it$/);
});

// Regression: either one ended the check in an exception that named no file.
test('a package.json that says no name, or cannot be read, is reported by its path', (t) => {
  const directory = mkdtempSync(join(tmpdir(), 'dependency-map-'));
  t.after(() => rmSync(directory, { recursive: true }));
  const errorFor = (text) => {
    writeFileSync(join(directory, 'package.json'), text);
    const manifests = [SHARED, manifestIn(directory, 'package.json')];
    const [error, ...rest] = checkDependencyMap(manifests, { shared: [] });
    assert.deepEqual(rest, []);
    return error;
  };
  assert.match(errorFor('{ "private": true }'), /^package\.json cannot be held .*no "name"/);
  assert.match(errorFor('{ "name": "@opp'), /^package\.json cannot be held .*JSON/);
});

test('the command goes by what is on disk, and passes once the map lists what a new package uses', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'dependency-map-'));
  t.after(() => rmSync(root, { recursive: true }));
  const write = (path, content) => {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), JSON.stringify(content));
  };
  const COMMAND = 'scripts/checks/repo/dependency-map.mjs';
  for (const path of [COMMAND, '.agents/hooks/is-main.mjs', 'scripts/lib']) {
    cpSync(join(ROOT, path), join(root, path), { recursive: true });
  }
  execFileSync('git', ['init', '-q'], { cwd: root });
  write('packages/shared/package.json', SHARED);
  write('packages/math/package.json', { name: '@oppenheimer/math' });
  execFileSync('git', ['add', 'packages'], { cwd: root });
  // git does not know yet that one is gone and that another has come.
  rmSync(join(root, 'packages/math'), { recursive: true });
  write('apps/web/package.json', web({ dependencies: ON_SHARED }));
  // Neither of these is a package of ours.
  writeFileSync(join(root, '.gitignore'), 'node_modules\n');
  write('apps/web/node_modules/react/package.json', { name: 'react' });
  write('apps/web/__fixtures__/app/package.json', { name: 'app' });

  const runWith = (packages) => {
    write('scripts/checks/repo/dependency-map.json', { packages });
    return spawnSync(process.execPath, [join(root, COMMAND)], { encoding: 'utf8' });
  };
  const refused = runWith({ shared: [], web: [] });
  assert.equal(refused.status, 1);
  assert.match(
    refused.stderr,
    /^Dependency map: 1 problem\n\n {2}✖ web now depends on shared, .*\n$/,
  );
  const listed = runWith({ shared: [], web: ['shared'] });
  assert.equal(listed.status, 0, listed.stderr);
  assert.match(listed.stdout, /^Dependency map: 1 dependencies/);
});
