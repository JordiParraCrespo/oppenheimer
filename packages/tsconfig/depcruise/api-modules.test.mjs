/**
 * What a module of the API is, asked by the import rules, the checks and the practices alike. A
 * wrong answer here breaks none of them: they go on, and see one module less.
 */
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { MODULE, moduleOf, modulesIn, OTHER_MODULE } from './api-modules.cjs';

test('a file is of the module inside another when it is in one, and of the one around it when not', () => {
  for (const [path, module] of [
    ['sessions/domain/work-session.entity.ts', 'sessions'],
    ['sessions/sessions.module.ts', 'sessions'],
    ['sessions/modules/sharing/domain/share.entity.ts', 'sessions/modules/sharing'],
    ['sessions/modules/sharing/sharing.module.ts', 'sessions/modules/sharing'],
    // A folder of a layer that has the name is none.
    ['sessions/domain/modules/module.policy.ts', 'sessions'],
    ['database/migrations/1-Add.ts', 'database'],
    ['main.ts', undefined],
  ]) {
    assert.equal(moduleOf(`apps/api/src/${path}`), module, path);
    assert.equal(moduleOf(`src/${path}`), module, path);
  }
  assert.equal(moduleOf('packages/shared/src/schemas/task.schema.ts'), undefined);
});

test('every module is listed, one inside another after it, and nothing else that src/ holds', () => {
  const src = mkdtempSync(join(tmpdir(), 'api-modules-'));
  const folders = ['tasks', 'bots/modules/web', 'bots/modules/places', 'bots/domain/modules/x'];
  for (const folder of [...folders, 'config', 'database', '__tests__'])
    mkdirSync(join(src, folder), { recursive: true });
  writeFileSync(join(src, 'main.ts'), '');
  const modules = modulesIn(src);
  rmSync(src, { recursive: true });
  assert.deepEqual(modules, ['bots', 'bots/modules/places', 'bots/modules/web', 'tasks']);
});

test('the module around another, one inside it and one beside it are other modules', () => {
  /** Whether a rule that says "from a module to any other" takes this import, as `$1` stands in it. */
  const isOther = (from, to) => {
    const [, module] = new RegExp(`^src/(${MODULE})/`).exec(`src/${from}/a.ts`);
    return new RegExp(`^src/${OTHER_MODULE.replace('$1', module)}/`).test(`src/${to}/b.ts`);
  };
  const [around, inside, beside] = ['bots', 'bots/modules/web', 'bots/modules/web-search'];
  for (const [from, to] of [
    [around, inside],
    [inside, around],
    [inside, beside],
    [beside, inside],
    [around, 'bots-chat'],
    ['tasks', inside],
  ])
    assert.ok(isOther(from, to), `${from} -> ${to}`);
  for (const module of [around, inside, beside]) {
    assert.ok(!isOther(module, module), module);
    assert.ok(!isOther(module, `${module}/domain`), module);
  }
});
