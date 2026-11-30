/**
 * The module-graph ratchet, tested against API trees built for the purpose:
 * running it over the repository only says the graph matches today, never
 * that a new or a dropped edge is caught.
 */
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, test } from 'node:test';
import { checkModuleGraph } from './check-api-module-graph.mjs';

const roots = [];
after(() => {
  for (const root of roots) rmSync(root, { recursive: true, force: true });
});

const TSCONFIG = JSON.stringify({ compilerOptions: { baseUrl: '.', paths: { '@/*': ['src/*'] } } });

async function check(files, modules) {
  const root = mkdtempSync(join(tmpdir(), 'oppenheimer-module-graph-'));
  roots.push(root);
  const all = {
    'tsconfig.json': TSCONFIG,
    'module-graph.json': JSON.stringify({ modules }),
    'src/gadget/gadget.module.ts': 'export class GadgetModule {}',
    'src/auth/auth.module.ts': 'export class AuthModule {}',
    ...files,
  };
  for (const [path, contents] of Object.entries(all)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), contents);
  }
  return (await checkModuleGraph(root)).map((e) => e.kind).sort();
}

const IMPORTS_GADGET = {
  'src/widget/widget.mapper.ts':
    "import { GadgetModule } from '../gadget/gadget.module';\nimport { AuthModule } from '@/auth/auth.module';\nexport const m = [GadgetModule, AuthModule];",
};

test('an import between modules the graph lists is allowed, and the kernel needs no entry', async () => {
  assert.deepEqual(await check(IMPORTS_GADGET, { widget: ['gadget'] }), []);
});

test('a module importing from one the graph does not list is reported, through a relative path or the @/ alias', async () => {
  assert.deepEqual(await check(IMPORTS_GADGET, {}), ['module-dependency-unlisted']);
  const alias = {
    'src/widget/widget.mapper.ts':
      "import { GadgetModule } from '@/gadget/gadget.module';\nexport const m = GadgetModule;",
  };
  assert.deepEqual(await check(alias, {}), ['module-dependency-unlisted']);
});

test('a listed dependency nothing imports any more is reported, and a spec importing across does not count', async () => {
  const spec = {
    'src/widget/widget.mapper.ts': 'export const m = 1;',
    'src/widget/__tests__/widget.spec.ts':
      "import { GadgetModule } from '../../gadget/gadget.module';\nexport const s = GadgetModule;",
  };
  assert.deepEqual(await check(spec, { widget: ['gadget'] }), ['module-dependency-unused']);
});

test('a graph entry that is not an array is refused, not matched by substring', async () => {
  assert.deepEqual(await check(IMPORTS_GADGET, { widget: 'gadget' }), [
    'module-dependency-unlisted',
    'module-graph-malformed',
  ]);
});
