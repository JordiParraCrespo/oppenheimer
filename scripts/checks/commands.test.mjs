/**
 * Each check as `pnpm check:*` starts it, on a repository with one thing wrong.
 * The tests beside a check are of its rules; these are that what a rule finds
 * reaches whoever ran the check, and fails it. On this repository every check
 * passes, and would as well if it dropped what it found. The API client's is in
 * `api/client.test.mjs`, beside the generators that it needs.
 */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { test } from 'node:test';
import { EXIT } from '../lib/check.mjs';
import { checkoutOf, ran } from '../lib/check-harness.mjs';
import { Checkout, ROOT } from '../lib/checkout.mjs';
import { Rule } from '../lib/rule-check.mjs';
import { ModuleGraph } from './api/module-graph.mjs';
import { PromptStrings } from './api/prompt-strings.mjs';
import { PublicApi } from './api/public-api.mjs';
import { ApiStructure } from './api/structure.mjs';
import { FirstLoad } from './frontend/bundle-size.mjs';
import { ControlHeights, ROOTS } from './frontend/control-heights.mjs';
import { ReactCompiler } from './frontend/react-compiler.mjs';
import { Singletons } from './frontend/singletons.mjs';
import { FrontendStructure } from './frontend/structure.mjs';
import {
  CATALOG_FILES,
  DESIGN_SYSTEM_INDEX,
  KIT_INDEX,
  UiCatalog,
} from './frontend/ui-catalog.mjs';
import { Changesets } from './repo/changesets.mjs';
import { DuplicationBudget } from './repo/duplication.mjs';
import { FeatureFlags } from './repo/feature-flags.mjs';
import { ProductSync } from './repo/product-sync.mjs';

/** A repository that holds `files` and what is installed in ours. */
function installed(t, files) {
  const checkout = checkoutOf(t, files);
  symlinkSync(`${ROOT}/node_modules`, checkout.path('node_modules'));
  return checkout;
}

async function fails(t, check, problem, ...args) {
  const { code, err } = await ran(t, check, ...args);
  assert.equal(code, EXIT.failed, err);
  assert.match(err, problem);
  return err;
}

// Regression: without its last line a check does nothing when it is started, and passes.
test('every check starts, and refuses an option that it does not know', () => {
  const checks = new Checkout()
    .filesUnder('scripts/checks')
    .filter((file) => file.endsWith('.mjs') && !file.endsWith('.test.mjs'))
    .filter((file) =>
      /^export class \w+ extends (?:Rule)?Check\b/m.test(readFileSync(`${ROOT}/${file}`, 'utf8')),
    );
  assert.ok(checks.length > 0);
  for (const file of checks) {
    const { status, stderr } = spawnSync(
      process.execPath,
      [`${ROOT}/${file}`, '--no-such-option'],
      {
        encoding: 'utf8',
      },
    );
    assert.equal(status, EXIT.couldNotRun, file);
    assert.match(stderr, /no-such-option/, file);
  }
});

// Regression: a rule that its check does not list is held by nobody, and its check passes.
test('every rule beside a check of rules is one that the check asks', async () => {
  for (const check of [new ApiStructure(), new FrontendStructure()]) {
    const area = check.debtFile.replace(/[^/]+$/, '');
    const beside = [];
    for (const file of new Checkout().filesUnder(area)) {
      if (file.endsWith('.test.mjs')) continue;
      const exported = Object.values(await import(`${ROOT}/${file}`));
      beside.push(...exported.filter((one) => one.prototype instanceof Rule));
    }
    const namesOf = (rules) => rules.map(({ name }) => name).sort();
    assert.ok(beside.length > 0, area);
    assert.deepEqual(namesOf(check.rules), namesOf(beside), area);
  }
});

const MODULE = { 'apps/api/src/gadget/gadget.module.ts': 'export class GadgetModule {}' };

test('the module graph names an import that is not listed', async (t) => {
  const checkout = checkoutOf(t, {
    ...MODULE,
    'apps/api/tsconfig.json': {},
    'apps/api/module-graph.json': { modules: {} },
    'apps/api/src/widget/widget.mapper.ts':
      "import { GadgetModule } from '../gadget/gadget.module';\nexport const m = GadgetModule;",
  });
  await fails(t, new ModuleGraph(checkout), /\[module-dependency-unlisted\] src\/widget/);
});

test('the API structure names a loose file in a module', async (t) => {
  const checkout = checkoutOf(t, { ...MODULE, 'apps/api/src/gadget/loose.ts': '' });
  await fails(t, new ApiStructure(checkout), /apps\/api\/src\/gadget\/loose\.ts: a module root/);
});

test('the API structure has nothing to say of a repository without the API', async (t) => {
  const { code, out } = await ran(t, new ApiStructure(checkoutOf(t, { 'README.md': '' })));
  assert.equal(code, EXIT.passed);
  assert.match(out, /not part of this project/);
});

test('the frontend structure names a feature that is no module, and a debt that is paid', async (t) => {
  const checkout = checkoutOf(t, { 'apps/mobile/features/gadget/lib/a.ts': '' });
  const err = await fails(t, new FrontendStructure(checkout), /features\/gadget: not a module of/);
  assert.match(err, /no longer breaks `one-component-per-file`; take it out of/);
});

test('the prompt strings name a sentence outside the prompts, and an entry that excuses nothing', async (t) => {
  const checkout = checkoutOf(t, {
    'apps/api/src/gadget/domain/prompts/answer.md': 'Answer.',
    'apps/api/src/gadget/tell.ts':
      "export const tell = 'You are an assistant that answers the person with a plan.';",
  });
  const err = await fails(t, new PromptStrings(checkout), /gadget\/tell\.ts:1: "You are an/);
  assert.match(err, /LEDGER: .* matches nothing/);
});

test('the public API names a driver type, and a package that does not compile', async (t) => {
  const backend = (name, index) => ({
    [`packages/backend/${name}/package.json`]: { name },
    [`packages/backend/${name}/tsconfig.json`]: {
      compilerOptions: { module: 'NodeNext', types: [], skipLibCheck: true, rootDir: './src' },
      include: ['src'],
    },
    [`packages/backend/${name}/src/index.ts`]: index,
  });
  const checkout = checkoutOf(t, {
    ...backend('driven', "import type { Redis } from 'ioredis';\nexport declare const c: Redis;"),
    'packages/backend/driven/node_modules/ioredis/package.json': { types: 'index.d.ts' },
    'packages/backend/driven/node_modules/ioredis/index.d.ts': 'export declare class Redis {}',
    ...backend('broken', 'export const n: number = "";'),
  });
  const check = new PublicApi(checkout);
  const err = await fails(t, check, /driven: packages\/backend\/.* exports a type from "ioredis"/);
  assert.match(err, /broken: does not compile/);
  // The ones that compile are listed all the same.
  const listed = await ran(t, check, '--list');
  assert.equal(listed.code, EXIT.couldNotRun);
  assert.match(listed.out, /^driven: ioredis$/m);
  assert.match(listed.err, /broken: does not compile/);
});

test('the first load names an app over its budget, a file that is not there, and no build', async (t) => {
  const app = {
    'apps/web/bundle-budget.json': { firstLoadKB: 1 },
    'apps/web/dist/index.html': '<script src="/a.js"></script><link href="/gone.css">',
  };
  // What gzip cannot make smaller: each is about 1.4KB of its own.
  const noise = (seed) => Array.from({ length: 900 }, (_, i) => Math.sin(seed + i)).join('');
  const heavy = checkoutOf(t, { ...app, 'apps/web/dist/a.js': noise(1) });
  const err = await fails(t, new FirstLoad(heavy), /KB over its budget of 1KB/);
  assert.match(err, /names gone\.css, which is not in dist/);
  const light = checkoutOf(t, {
    ...app,
    'apps/web/dist/index.html': '<script src="/a.js"></script>',
    'apps/web/dist/a.js': '1;',
  });
  assert.equal((await ran(t, new FirstLoad(light))).code, EXIT.passed);
  const unbuilt = checkoutOf(t, { 'apps/web/bundle-budget.json': { firstLoadKB: 1 } });
  await fails(t, new FirstLoad(unbuilt), /no build found at apps\/web\/dist/);
});

test('the control heights name one by hand in a component, and not in a story', async (t) => {
  const button = 'export const B = () => <button className="h-8" />;';
  const empty = Object.fromEntries(ROOTS.map((folder) => [`${folder}/index.ts`, '']));
  const files = { ...empty, [`${ROOTS[0]}/b.stories.tsx`]: button };
  const checkout = checkoutOf(t, { ...files, [`${ROOTS[0]}/b.tsx`]: button });
  const err = await fails(t, new ControlHeights(checkout), /b\.tsx: 1 hand-written .*, 0 allowed/);
  assert.doesNotMatch(err, /b\.stories\.tsx/);
});

test('the compiler reports a bail-out, and fails for one only when asked to', async (t) => {
  const checkout = installed(t, {
    'apps/web/package.json': {},
    'apps/web/src/list.tsx':
      'export function List({ on }) {\n  if (on) useThing();\n  return <p />;\n}\n',
    ...Object.fromEntries(
      ['core', 'consumer', 'web', 'design-system/web'].map((name) => [
        `packages/frontend/${name}/src/index.ts`,
        '',
      ]),
    ),
  });
  const reported = await ran(t, new ReactCompiler(checkout));
  assert.equal(reported.code, EXIT.passed, reported.err);
  assert.match(reported.out, /1 files compiled, 1 with a function left uncompiled/);
  const { out } = await ran(t, new ReactCompiler(checkout), '--json');
  const { files, bailouts } = JSON.parse(out);
  assert.deepEqual([files, bailouts[0].file, bailouts[0].line], [1, 'apps/web/src/list.tsx', 2]);
  await fails(t, new ReactCompiler(checkout), /apps\/web\/src\/list\.tsx:2/, '--strict');
  await fails(t, new ReactCompiler(checkout), /list\.tsx:2/, '--strict', '--json');
  // Regression: a sentence came after the JSON, and nothing could read it.
  rmSync(checkout.path('apps/web/src/list.tsx'));
  writeFileSync(checkout.path('apps/web/src/list.ts'), '');
  const clean = await ran(t, new ReactCompiler(checkout), '--strict', '--json');
  assert.deepEqual(JSON.parse(clean.out), { files: 0, bailouts: [] });
});

test('the singletons name one that nothing installs, and one installed twice', async (t) => {
  const lockfile = (versions) => `lockfileVersion: '9.0'

importers:

  apps/web:
    dependencies:
${versions.map((version, i) => `      p${i}:\n        specifier: '*'\n        version: 1.0.0(react@${version})\n`).join('')}
packages:

snapshots:

${versions.map((version, i) => `  p${i}@1.0.0(react@${version}):\n    dependencies:\n      react: ${version}\n\n  react@${version}: {}\n`).join('\n')}`;
  const web = { 'apps/web/package.json': { singletons: ['react'] } };
  const run = (versions) =>
    new Singletons(checkoutOf(t, { ...web, 'pnpm-lock.yaml': lockfile(versions) }));
  const one = await ran(t, run(['19.2.3']));
  assert.deepEqual([one.code, one.out.split('\n')[0]], [EXIT.passed, 'apps/web: react@19.2.3']);
  await fails(t, run(['19.2.3', '18.0.0']), /react resolves to 2 installed copies/);
  await fails(t, run([]), /nothing it uses installs it/);
});

test('the UI catalog names a row for what is not exported', async (t) => {
  const row = '| Need | Use | Not |\n| --- | --- | --- |\n| a mark | `Gone` | a span |\n';
  const checkout = checkoutOf(t, {
    ...Object.fromEntries(CATALOG_FILES.map((file) => [file, row])),
    [DESIGN_SYSTEM_INDEX]: 'export {};',
    [KIT_INDEX]: 'export {};',
  });
  await fails(t, new UiCatalog(checkout), /Gone/);
});

test('the changesets name one for a package that is not there', async (t) => {
  const checkout = installed(t, {
    'package.json': { name: 'root', private: true },
    'pnpm-workspace.yaml': 'packages: []\n',
    '.changeset/config.json': {},
    '.changeset/one.md': "---\n'gone': patch\n---\n\nA change.\n",
  });
  await fails(t, new Changesets(checkout), /gone/);
});

test('the duplication budget lists the largest copies, and says what to do', async (t) => {
  const block = Array.from({ length: 12 }, (_, i) => `const v${i} = compute(${i});`).join('\n');
  const checkout = checkoutOf(t, {
    'apps/a/one.ts': block,
    'packages/b/two.ts': block,
    'scripts/checks/repo/duplication-budget.json': {
      window: 10,
      production: { maxPercent: 1 },
      tests: { maxPercent: 1 },
    },
  });
  const err = await fails(t, new DuplicationBudget(checkout), /production: 100%/);
  assert.match(err, /12 lines {2}apps\/a\/one\.ts:1-12 {2}≡ {2}packages\/b\/two\.ts:1-12/);
  assert.match(err, /Fold the copy you added/);
});

test('the feature flags name one that only a test, generated code and the catalog read', async (t) => {
  const read = "useFeatureFlag('unread');";
  const checkout = checkoutOf(t, {
    'packages/shared/src/feature-flags/catalog.ts': `// Reads as 'unread'.
export const FEATURE_FLAGS = {
  unread: { kind: 'ops', type: 'boolean', defaultValue: true },
  read: { kind: 'ops', type: 'boolean', defaultValue: true },
};`,
    'apps/web/src/a.spec.ts': read,
    'apps/web/src/__tests__/b.ts': read,
    'apps/web/src/generated/c.ts': read,
    'apps/web/coverage/d.js': read,
    'apps/web/src/e.ts': "useFeatureFlag('read');",
  });
  const err = await fails(
    t,
    new FeatureFlags(checkout),
    /unread: declared in the catalog but read/,
  );
  assert.match(err, /1 problem\n/);
});

test('the product notes are compared with the base, and a trailer on the branch answers', async (t) => {
  const checkout = checkoutOf(t, { 'product/roadmap.md': 'One.\n' });
  const AUTHOR = ['-c', 'user.name=t', '-c', 'user.email=t@localhost'];
  const commit = (message) =>
    checkout.git(...AUTHOR, 'commit', '-q', '--allow-empty', '-am', message);
  commit('base');
  checkout.git('branch', 'base');
  checkout.git('rm', '-q', 'product/roadmap.md');
  commit('docs: drop the roadmap');
  await fails(t, new ProductSync(checkout), /product\/roadmap\.md changed, but/, '--base', 'base');
  commit('docs: why\n\nProduct-Sync: nothing it says changes');
  assert.equal((await ran(t, new ProductSync(checkout), '--base', 'base')).code, EXIT.passed);
  const { out } = await ran(t, new ProductSync(checkout), '--base', 'gone');
  assert.match(out, /no gone to compare with; skipped/);
});
