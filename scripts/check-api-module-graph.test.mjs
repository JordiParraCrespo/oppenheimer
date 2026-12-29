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

async function failures(files, modules) {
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
  return checkModuleGraph(root);
}

const check = async (files, modules) => (await failures(files, modules)).map((e) => e.kind).sort();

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

test('two modules importing each other are a cycle even when listed, through unrelated files and types alone', async () => {
  const errors = await failures(
    {
      'src/widget/widget.mapper.ts':
        "import type { Gadget } from '../gadget/gadget.types';\nexport const m = (g: Gadget) => g;",
      'src/widget/widget.port.ts': 'export interface WidgetPort { id: string }',
      'src/gadget/gadget.types.ts': 'export interface Gadget { id: string }',
      'src/gadget/gadget.adapter.ts':
        "import type { WidgetPort } from '../widget/widget.port';\nexport const a = (w: WidgetPort) => w;",
    },
    { widget: ['gadget'], gadget: ['widget'] },
  );
  assert.deepEqual(
    errors.map((e) => e.kind),
    ['module-dependency-cycle'],
  );
  assert.match(errors[0].message, /gadget → widget → gadget/);
  assert.match(errors[0].message, /src\/gadget\/gadget\.adapter\.ts imports from widget/);
});

test('a cycle through a third module is reported once, and naming a module in an inline import type counts', async () => {
  const errors = await failures(
    {
      'src/widget/a.ts': "export type A = import('../gadget/b').B;",
      'src/gadget/b.ts': "import { c } from '../doodad/c';\nexport type B = typeof c;",
      'src/doodad/c.ts': 'export const c = 1;',
      'src/doodad/d.ts': "export const d = () => import('../widget/e');",
      'src/widget/e.ts': 'export const e = 1;',
    },
    { widget: ['gadget'], gadget: ['doodad'], doodad: ['widget'] },
  );
  assert.deepEqual(
    errors.map((e) => e.kind),
    ['module-dependency-cycle'],
  );
});

test('a module inside another needs a line for each it imports, the one around it among them', async () => {
  const files = {
    'src/widget/a.ts': 'export const a = 1;',
    'src/widget/modules/cog/b.ts':
      "import { a } from '../../a';\nimport { c } from '../gear/c';\nexport const b = [a, c];",
    'src/widget/modules/gear/c.ts': 'export const c = 1;',
    'src/gadget/d.ts': "import { b } from '../widget/modules/cog/b';\nexport const d = b;",
  };
  const cog = 'widget/modules/cog';
  const listed = { [cog]: ['widget', 'widget/modules/gear'], gadget: [cog] };
  assert.deepEqual(await check(files, listed), []);
  assert.deepEqual(await check(files, { [cog]: ['widget'], gadget: ['widget'] }), [
    'module-dependency-unlisted',
    'module-dependency-unlisted',
    'module-dependency-unused',
  ]);
});

test('a module may not import from one inside it, listed or not', async () => {
  const files = {
    'src/widget/a.ts': "import { b } from './modules/cog/b';\nexport const a = b;",
    'src/widget/modules/cog/b.ts': 'export const b = 1;',
  };
  assert.deepEqual(await check(files, { widget: ['widget/modules/cog'] }), [
    'module-imports-its-part',
  ]);
});

test('a module and one inside it that import each other are a cycle', async () => {
  const [part, error, ...more] = await failures(
    {
      'src/widget/a.ts': "import { b } from './modules/cog/b';\nexport const a = b;",
      'src/widget/c.ts': 'export const c = 1;',
      'src/widget/modules/cog/b.ts': 'export const b = 1;',
      'src/widget/modules/cog/d.ts': "import { c } from '../../c';\nexport const d = c;",
    },
    { widget: ['widget/modules/cog'], 'widget/modules/cog': ['widget'] },
  );
  assert.equal(part.kind, 'module-imports-its-part');
  assert.match(error.message, /widget → widget\/modules\/cog → widget/);
  assert.deepEqual(more, []);
});

test('modules that share a dependency, and one that reaches it by two ways, are no cycle', async () => {
  const files = {
    'src/widget/a.ts':
      "import { b } from '../gadget/b';\nimport { c } from '../doodad/c';\nexport const a = [b, c];",
    'src/gadget/b.ts': "import { c } from '../doodad/c';\nexport const b = c;",
    'src/doodad/c.ts': 'export const c = 1;',
  };
  assert.deepEqual(await check(files, { widget: ['doodad', 'gadget'], gadget: ['doodad'] }), []);
});
