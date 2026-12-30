import assert from 'node:assert/strict';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { after, before, describe, it } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { applyBreak, breaksOf } from './tests-prove/breaks.mjs';
import { changedLines, isProduction, linesOfDiff } from './tests-prove/changed-lines.mjs';
import { judgeAll } from './tests-prove/judge.mjs';
import { dropUnused, moduleCacheOf } from './tests-prove/module-cache.mjs';
import { instrument } from './tests-prove/probes.mjs';
import { whenQuiet } from './tests-prove/quiet.mjs';
import { sqlBreaks } from './tests-prove/sql-breaks.mjs';
import { chosenFor } from './tests-prove/turns.mjs';
import { readWorkspace, sourceBehind } from './tests-prove/workspace.mjs';
import { testsProve } from './tests-prove.mjs';

const REPOSITORY = resolve(dirname(fileURLToPath(import.meta.url)), '../..');

/** Around everything the tests write, since a `describe` that is filtered out runs no `after`. */
const SCRATCH = mkdtempSync(join(tmpdir(), 'tests-prove-test-'));
after(() => rmSync(SCRATCH, { recursive: true, force: true }));

/** A repository of its own. What is written after `commit` counts as the branch's. */
function repository() {
  const root = mkdtempSync(join(SCRATCH, 'repository-'));
  const git = (...args) => execFileSync('git', args, { cwd: root });
  const write = (path, text) => {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  };
  mkdirSync(join(root, 'node_modules'));
  symlinkSync(join(REPOSITORY, 'node_modules/vitest'), join(root, 'node_modules/vitest'));
  write('.gitignore', 'node_modules\ndist\n');
  const commit = () => {
    git('init', '--quiet');
    git('add', '.');
    git('-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '--quiet', '-m', 'base');
  };
  return { root, git, write, commit };
}

const allLines = (text) => new Set(text.split('\n').map((_, index) => index + 1));
const breaksIn = (text, lines = allLines(text), path = 'apps/api/src/a.ts') =>
  breaksOf(path, text, lines).breaks;
const whats = (text) => breaksIn(text).map(({ what }) => what);

describe('breaksOf', () => {
  it('silences a guard, and loses one operand of a condition at a time', () => {
    assert.deepEqual(whats('function f(a) {\n  if (a.gone) throw new Error();\n}'), [
      '`if (a.gone)` never holds',
    ]);
    assert.deepEqual(whats('const f = (a) => a.live && !a.expired;'), [
      'dropped `!a.expired` from the condition',
      'dropped `a.live` from the condition',
    ]);
  });

  it('keeps the half of a condition that only the type checker needs', () => {
    assert.deepEqual(whats("const f = (a) => a.at !== null && a.at > 3 && a.kind === 'x';"), [
      "dropped `a.kind === 'x'` from the condition",
      'dropped `a.at > 3` from the condition',
      '`>` became `>=`',
    ]);
  });

  it('drops a schema check, and a field of the object it describes', () => {
    const schema = 'export const batchSchema = z.object({\n  ids: z.array(z.uuid()).max(100),\n});';
    assert.deepEqual(whats(schema), ['dropped `.max(100)`', 'dropped `ids`']);
    assert.deepEqual(whats('const most = (a, b) => Math.max(a, b);'), []);
  });

  it('drops a returned field and either side of a default', () => {
    const text = [
      'const f = (row) => ({',
      '  id: row.id,',
      "  zone: row.zone ?? 'UTC',",
      '  at: row.at ?? null,',
      '});',
    ].join('\n');
    assert.deepEqual(whats(text), [
      'dropped `id`',
      "always `'UTC'`, never `row.zone`",
      "without `?? 'UTC'`",
      'always `null`, never `row.at`',
    ]);
  });

  it('drops a field emptied by an update, not one that is empty from the start', () => {
    assert.deepEqual(whats('const f = (rows, id) => rows.update(id, { endedAt: null });'), [
      'dropped `endedAt`',
    ]);
    assert.deepEqual(whats('const f = (Run) => new Run({ props: { endedAt: null } });'), [
      'dropped `props`',
    ]);
  });

  it('reads the days of another zone in UTC', () => {
    assert.deepEqual(whats('const f = (q) => days(q.from, q.timeZone);'), [
      'in UTC, not in `q.timeZone`',
      '`q.timeZone` not passed to `days`',
    ]);
  });

  it('leaves logs, decorators, types and imports alone', () => {
    const text = [
      "import { a } from './a';",
      "@ApiProperty({ description: 'x', nullable: true })",
      'class Row {',
      '  run(count) {',
      "    this.logger.log({ message: 'done', count });",
      '    if (count > 0) this.logger?.warn(refusedLog({ count }));',
      '  }',
      '}',
      'interface Shape { a: string }',
    ].join('\n');
    assert.deepEqual(whats(text), []);
  });

  // Regression: whatever had `log` or `span` in its name was taken for a log, a list of entries too.
  it('breaks what is only called like a log', () => {
    assert.deepEqual(whats('const f = (log) => log.filter((entry) => entry.isOpen);'), [
      'dropped `.filter((entry) => entry.isOpen)`',
    ]);
    assert.deepEqual(whats('const f = (q) => span(q.from, q.timeZone);'), [
      'in UTC, not in `q.timeZone`',
      '`q.timeZone` not passed to `span`',
    ]);
  });

  it('looks only at the lines it is given', () => {
    const text = 'const f = (a) => a.x && a.y;\nconst g = (a) => a.x > 1;';
    assert.deepEqual(
      breaksIn(text, new Set([2])).map(({ what }) => what),
      ['`>` became `>=`'],
    );
  });

  it('never makes a text that does not parse', () => {
    const text = 'const f = (a, b) => ({ a, ...b, c: a?.d ?? 0, e: a.f || b.g ? [a] : [] });';
    for (const broken of breaksIn(text)) {
      const { diagnostics } = ts.transpileModule(applyBreak(text, broken), {
        reportDiagnostics: true,
      });
      assert.deepEqual(diagnostics, [], broken.what);
    }
  });
});

describe('instrument', () => {
  it('records what ran and changes nothing else', () => {
    const text = [
      'function price(row, extra) {',
      "  if (row.free) return { total: 0, note: 'free' };",
      '  const parts = row.parts?.filter((part) => part.cost > 0) ?? [];',
      '  row.seen = true;',
      '  return { total: parts.length, ...extra, note: extra?.note ?? null };',
      '}',
    ].join('\n');
    const { breaks, blocks } = breaksOf('a.ts', text, allLines(text));
    const probes = [...breaks, ...blocks].map(({ probe }, id) => ({ id, ...probe }));
    const run = (source, row) => new Function(`${source}; return price;`)()(row, { note: 'n' });
    const seen = new Set();
    globalThis.testsProveHit = (id) => seen.add(id);
    after(() => delete globalThis.testsProveHit);

    for (const row of [{ free: true }, { parts: [{ cost: 1 }, { cost: 0 }] }, {}]) {
      assert.deepEqual(run(instrument(text, probes), { ...row }), run(text, { ...row }));
    }
    assert.equal(seen.size, probes.length);
  });
});

describe('sqlBreaks', () => {
  it('makes a condition filter nothing while it still names its parameters', () => {
    const sql = 'SELECT 1 FROM t WHERE t."a" = $1 AND (t."b" IS NULL OR t."c" > $2) ORDER BY 1';
    assert.deepEqual(
      sqlBreaks(sql).map((broken) => applyBreak(sql, broken)),
      [
        'SELECT 1 FROM t WHERE (t."a" = $1 OR TRUE) AND (t."b" IS NULL OR t."c" > $2) ORDER BY 1',
        'SELECT 1 FROM t WHERE t."a" = $1 AND (t."b" IS NULL OR (t."c" > $2 OR TRUE)) ORDER BY 1',
        'SELECT 1 FROM t WHERE t."a" = $1 AND ((t."b" IS NULL OR t."c" > $2) OR TRUE) ORDER BY 1',
      ],
    );
  });

  it('reads BETWEEN as one condition, COALESCE as a write that can be lost, and prose as prose', () => {
    assert.deepEqual(
      sqlBreaks('UPDATE t SET "at" = COALESCE("at", $3) WHERE "d" BETWEEN $1 AND $2').map(
        ({ what }) => what,
      ),
      ['dropped the SQL condition `"d" BETWEEN $1 AND $2`', '`COALESCE("at", $3)` became `$3`'],
    );
    assert.deepEqual(sqlBreaks('Select a plan or continue'), []);
  });

  it('leaves a null check alone where a comparison refuses nulls already', () => {
    const kept = (where) => sqlBreaks(`SELECT 1 FROM t WHERE ${where}`).map(({ what }) => what);
    assert.deepEqual(kept('t."at" IS NOT NULL AND t."at" > $1'), [
      'dropped the SQL condition `t."at" > $1`',
    ]);
    assert.equal(kept('t."at" IS NOT NULL AND t."by" = $1').length, 2);
  });
});

describe('the changed lines', () => {
  it('reads the added side of each hunk', () => {
    const diff = [
      '--- a/apps/api/src/a.ts',
      '+++ b/apps/api/src/a.ts',
      '@@ -3,3 +3,4 @@ x',
      ' kept',
      '-was',
      '+is',
      '+added',
      ' kept',
      '@@ -20,3 +21,2 @@',
      ' kept',
      '-gone',
      ' kept',
    ].join('\n');
    assert.deepEqual([...linesOfDiff(diff).get('apps/api/src/a.ts')], [4, 5]);
  });

  it('gives a function added below one like it its own lines, not the last ones of the other', () => {
    const { root, write, commit } = repository();
    const path = 'packages/a/src/a.ts';
    const saves = (name) =>
      `export function ${name}(app) {\n  return use({\n    save: () => app.${name}(),\n    done() {\n      app.end();\n    },\n  });\n}\n`;
    // Git skips the end that two versions share, a KB at a time: here, into the function above.
    const rest = '// the rest\n'.repeat(82);
    write(path, `${saves('first')}\n${rest}`);
    commit();
    write(path, `${saves('first')}\n${saves('added')}\n${rest}`);

    const changed = [...changedLines(root, 'HEAD').get(path)];

    assert.deepEqual([changed[0], changed.at(-1)], [10, 18]);
  });

  it('reads the same lines whatever the name of the file and the git settings of the person', () => {
    const { root, git, write, commit } = repository();
    const [moved, ...others] = ['a.ts', 'año.ts', 'two words.ts'].map(
      (name) => `apps/shop/src/${name}`,
    );
    const text = 'const a = 1;\nconst b = 1;\n\nconst c = 1;\n';
    for (const path of ['apps/shop/src/old.ts', ...others]) write(path, text);
    commit();
    git('mv', 'apps/shop/src/old.ts', moved);
    for (const path of [moved, ...others]) write(path, text.replace('c = 1', 'c = 2'));
    write('apps/shop/src/new año.ts', 'const d = 1;');
    git('config', 'diff.suppressBlankEmpty', 'true');
    git('config', 'diff.renames', 'false');
    for (const setting of ['diff.mnemonicPrefix', 'diff.noprefix']) {
      git('config', setting, 'true');
      assert.deepEqual(
        [...changedLines(root, 'HEAD')].map(([path, lines]) => [path, ...lines]),
        [...[moved, ...others].map((path) => [path, 4]), ['apps/shop/src/new año.ts', 1]],
        setting,
      );
    }
  });

  it('leaves out what a merge of main brings, before it is committed too', () => {
    const { root, git, write, commit } = repository();
    write('packages/a/src/old.ts', 'const a = 1;');
    commit();
    git('branch', '--quiet', 'feature');
    write('packages/a/src/of-main.ts', 'const b = 1;');
    commit();
    git('update-ref', 'refs/remotes/origin/main', 'HEAD');
    git('checkout', '--quiet', 'feature');
    write('packages/a/src/own.ts', 'const c = 1;');
    commit();
    git('-c', 'user.name=t', '-c', 'user.email=t@t', 'merge', '--no-commit', 'origin/main');

    assert.deepEqual([...changedLines(root).keys()], ['packages/a/src/own.ts']);
  });

  it('counts production sources only, the settings a deployment gives among them', () => {
    assert.ok(isProduction('apps/api/src/tasks/task.mapper.ts'));
    assert.ok(isProduction('apps/api/src/config/redis.config.ts'));
    for (const path of [
      'apps/api/src/tasks/__tests__/tasks-ports.spec-support.ts',
      'apps/api/src/tasks/database/migrations/1-AddTask.ts',
      'apps/api/vitest.integration.config.ts',
      'packages/frontend/consumer/vitest.setup.ts',
      'packages/shared/src/guide/guide-pages.gen.ts',
      // Its tests read the built pages, so no spec could notice a break in it.
      'apps/landing/src/lib/json-ld.ts',
      'scripts/a.ts',
    ]) {
      assert.ok(!isProduction(path), path);
    }
  });
});

describe('chosenFor', () => {
  const UNIT = { isIntegration: false };
  const INTEGRATION = { isIntegration: true };
  const RULE = { path: 'packages/a/src/rule.ts', specs: ['rule.spec.ts'] };
  const REPOSITORY_FILE = {
    path: 'apps/api/src/a/database/a.repository.ts',
    specs: ['a.spec.ts', 'a.integration.spec.ts'],
  };
  const breaksIn = (of, ...names) => names.map((name) => ({ of, name, kind: 'boundary' }));
  /** What a suite left behind that ran all of them, and tried those it has an answer for. */
  const after = (suite, ran, answers) => ({
    suite,
    ran: new Map(ran.map((broken) => [broken, ['a.spec.ts']])),
    noticed: new Map(answers.map((by, index) => [ran[index], by])),
  });
  const namesOf = (chosen) => chosen.map(({ name }) => name);

  // Regression: the specs of another package were asked instead, and that they pass was a finding.
  it('leaves what the first specs had no room for, and looks again at what went by them', () => {
    const ran = breaksIn(RULE, 'seen', 'went by', 'no room', 'no room either');
    const results = [after(UNIT, ran, [{ message: 'expected 2 to be 1' }, undefined])];

    for (const max of [2, 60]) {
      const chosen = chosenFor(UNIT, ran, { results, waiting: [], max });
      assert.deepEqual(namesOf(chosen), ['went by']);
    }
  });

  it('asks no integration spec about a rule that went by its own', () => {
    const ran = breaksIn({ ...RULE, path: 'apps/api/src/a/domain/rule.ts' }, 'went by');
    const results = [after(UNIT, ran, [undefined])];

    assert.deepEqual(chosenFor(INTEGRATION, ran, { results, waiting: [], max: 60 }), []);
  });

  it('keeps room for what only a later suite may judge, in the same file too', () => {
    const rule = breaksIn(RULE, 'a', 'b', 'c');
    const query = breaksIn(REPOSITORY_FILE, 'd', 'e', 'f');
    const all = [...rule, ...query];

    const first = chosenFor(UNIT, all, { results: [], waiting: all, max: 4 });
    const results = [after(UNIT, all, [undefined, undefined])];
    const second = chosenFor(INTEGRATION, all, { results, waiting: [], max: 4 });

    assert.deepEqual(namesOf(first), ['a', 'b']);
    assert.deepEqual(namesOf(second), ['a', 'b', 'd', 'e']);
  });

  it('takes the third break of a line after the first ones of every file', () => {
    const [a, b, c] = breaksIn(RULE, 'a', 'b', 'c');
    const [d] = breaksIn({ ...RULE, path: 'packages/a/src/other.ts' }, 'd');
    const ran = [a, b, { ...c, isSpare: true }, d];
    const namesAt = (max) => namesOf(chosenFor(UNIT, ran, { results: [], waiting: [], max }));

    assert.deepEqual(namesAt(3), ['a', 'd', 'b']);
    assert.deepEqual(namesAt(4), ['a', 'd', 'b', 'c']);
  });
});

const proveIn = (root, options) =>
  testsProve(root, {
    names: [],
    base: 'HEAD',
    max: 60,
    lanes: 1,
    integration: false,
    ...options,
  });

const manifest = (name, more) => JSON.stringify({ name, ...more });
const linesOf = (...lines) => `${lines.join('\n')}\n`;
const configWith = (test) =>
  `import { defineConfig } from 'vitest/config';\nexport default defineConfig({ test: ${JSON.stringify(test)} });\n`;

describe('the source behind an import', () => {
  const { root, write } = repository();
  const importer = join(root, 'apps/shop/src/basket.ts');
  const sourceOf = (specifier) => {
    const source = sourceBehind(readWorkspace(root), specifier, importer);
    return source && relative(root, source);
  };

  before(() => write('apps/shop/package.json', manifest('shop')));

  it('is found in a package with a build for Node and one for a browser', () => {
    const buildIn = (dir) => ({ types: `${dir}/index.d.ts`, default: `${dir}/index.js` });
    const exports = { '.': { node: buildIn('./dist'), import: buildIn('./dist/esm') } };
    write('packages/agents/package.json', manifest('@prove/agents', { exports }));
    write('packages/agents/src/index.ts', '');

    assert.equal(sourceOf('@prove/agents'), 'packages/agents/src/index.ts');
  });

  it('is the one that the closest entry names, whatever their order', () => {
    const exports = {
      './*': './src/components/*.tsx',
      './hooks/*': './src/hooks/*.ts',
      './utils': './src/lib/utils.ts',
    };
    write('packages/kit/package.json', manifest('@prove/kit', { exports }));
    const files = ['components/button.tsx', 'hooks/use-now.ts', 'lib/utils.ts'];
    for (const file of files) write(`packages/kit/src/${file}`, '');

    assert.deepEqual(
      ['button', 'hooks/use-now', 'utils', 'none'].map((name) => sourceOf(`@prove/kit/${name}`)),
      [...files.map((file) => `packages/kit/src/${file}`), undefined],
    );
  });
});

describe('judgeAll', () => {
  const SPECS = ['order.spec.ts', 'basket.spec.ts', 'stock.spec.ts'];
  const breakTo = (text) => ({
    of: { file: 'order.ts', text: 'right' },
    start: 0,
    end: 5,
    with: text,
  });
  const SEEN = { test: 'has its id', message: "expected undefined to be 'a'" };
  const MET = { test: 'hears one message', message: 'expected 2 to be 1' };
  const NO_ROOM = { message: 'No free room left' };
  const MOST_RUNS = 100;

  /**
   * A lane as `openLane` gives one. At each run its specs take a room of the server,
   * and hear whoever runs the same one there at that moment.
   */
  function laneOn(server) {
    let taken = 0;
    let isFresh = true;
    return {
      get isFresh() {
        return isFresh;
      },
      async ask({ texts: [[, text] = []], specs }, limitMs) {
        isFresh = false;
        server.runs += 1;
        assert.ok(server.runs < MOST_RUNS, 'the judging goes round in circles');
        const hasMet = specs.some((spec) => server.running.has(spec));
        for (const spec of specs) server.running.add(spec);
        await sleep(1);
        for (const spec of specs) server.running.delete(spec);
        const failing = (failure) => ({ hits: [], failures: [{ spec: specs[0], ...failure }] });
        if (server.free === 0) return failing(NO_ROOM);
        server.free -= 1;
        taken += 1;
        if (hasMet) return failing(MET);
        const answer = server.answerTo(text, limitMs);
        return answer?.message ? failing(answer) : { hits: [], failures: [], ...answer };
      },
      async letGo() {
        if (server.takesBack) server.free += taken;
        taken = 0;
        isFresh = true;
      },
    };
  }
  const honest = (text) => (text === 'seen' ? SEEN : undefined);

  /** Who noticed each break, as far as the run came. */
  async function judge(texts, { lanes = 1, specs = SPECS, ...server }) {
    const shared = {
      free: Infinity,
      takesBack: true,
      answerTo: honest,
      running: new Set(),
      runs: 0,
      ...server,
    };
    const noticed = [];
    const breaks = texts.map(breakTo);
    const judging = judgeAll(
      Array.from({ length: lanes }, () => laneOn(shared)),
      breaks,
      {
        ran: new Map(breaks.map((broken, index) => [broken, [specs[index % specs.length]]])),
        wholeMs: 100,
        onJudged: (broken, by) => noticed.push(`${broken.with}: ${by?.message ?? 'nobody'}`),
      },
    );
    const trouble = await judging.then(
      () => undefined,
      (error) => `${error.spec}: ${error.message}`,
    );
    return { noticed: noticed.toSorted(), trouble };
  }
  const TEXTS = ['seen', 'unseen', 'seen', 'unseen', 'unseen'];
  const RIGHT = {
    noticed: [...Array(2).fill(`seen: ${SEEN.message}`), ...Array(3).fill('unseen: nobody')],
    trouble: undefined,
  };

  it('takes no spec that could not start for a witness, however little room a server has', async () => {
    for (const free of [2, 3, 4]) assert.deepEqual(await judge(TEXTS, { free }), RIGHT);
  });

  it('takes a spec that the break stops from starting for a witness, however little room there is', async () => {
    const thrown = { message: 'Cannot read properties of undefined' };
    const answerTo = (text) => (text === 'throws' ? thrown : honest(text));
    for (const free of [2, 3, 4]) {
      const { noticed } = await judge(['unseen', 'throws', 'throws'], { free, answerTo });

      assert.deepEqual(noticed, [...Array(2).fill(`throws: ${thrown.message}`), 'unseen: nobody']);
    }
  });

  it('goes on with one lane where a server has no room for more', async () => {
    for (const free of [2, 3, 4]) assert.deepEqual(await judge(TEXTS, { free, lanes: 3 }), RIGHT);
  });

  it('never runs a spec beside itself, since the two would meet on a server', async () => {
    for (const count of [1, 2, 3]) {
      const specs = SPECS.slice(0, count);
      assert.deepEqual(await judge(TEXTS, { specs, lanes: 3 }), RIGHT);
    }
  });

  it('ends with the cause when a fresh process has no room either', async () => {
    const { noticed, trouble } = await judge(TEXTS, { free: 2, takesBack: false });

    assert.deepEqual(noticed, RIGHT.noticed.slice(1, 3));
    assert.equal(trouble, 'stock.spec.ts: No free room left');
  });

  it('ends with the cause when every test has begun to fail, whatever is broken', async () => {
    let runs = 0;
    const answerTo = (text) => {
      runs += 1;
      return runs > 2 ? { ...SEEN, message: 'connect ECONNREFUSED' } : honest(text);
    };

    const { trouble } = await judge(TEXTS, { answerTo });

    assert.equal(trouble, 'order.spec.ts: connect ECONNREFUSED');
  });

  it('counts a test that ran out of time only when it does so again', async () => {
    const late = { ...SEEN, message: 'Test timed out in 5000ms.' };
    let isBusy = true;
    const answerTo = (text) => {
      if (text === 'hangs' || (text === 'unseen' && isBusy)) {
        isBusy = false;
        return late;
      }
      return honest(text);
    };

    const { noticed } = await judge(['unseen', 'hangs'], { answerTo });

    assert.deepEqual(noticed, ['hangs: Test timed out in 5000ms.', 'unseen: nobody']);
  });

  it('takes a run for endless only where the same specs had time enough, however slow the machine', async (t) => {
    let nowMs = 0;
    t.mock.method(performance, 'now', () => nowMs);
    const answerTo = (text, limitMs) => {
      const ms = text === 'loops' ? Infinity : 30_000;
      nowMs += Math.min(ms, limitMs);
      return ms > limitMs ? { timedOut: true } : honest(text);
    };

    const { noticed } = await judge(['unseen', 'loops'], { answerTo });

    assert.deepEqual(noticed, ['loops: never finished', 'unseen: nobody']);
  });

  it('waits only once for a run that never ends where the specs are quick', async () => {
    let waits = 0;
    const answerTo = (text) => {
      if (text !== 'loops') return honest(text);
      waits += 1;
      return { timedOut: true };
    };

    const { noticed } = await judge(['loops'], { answerTo });

    assert.deepEqual({ noticed, waits }, { noticed: ['loops: never finished'], waits: 1 });
  });
});

/** One package, `apps/shop`, whose every source counts as added. */
function shopWith(files) {
  const { root, write, commit } = repository();
  write('apps/shop/package.json', manifest('shop'));
  write('apps/shop/vitest.config.ts', configWith({}));
  commit();
  for (const [path, text] of Object.entries(files)) write(`apps/shop/${path}`, text);
  return { root, write, prove: (options) => proveIn(root, options) };
}

/** The phone app and its kit are on it, and bring it with them. */
function putOnVitest3(root, path) {
  const vitest = 'node_modules/vitest';
  mkdirSync(join(root, path, 'node_modules'));
  symlinkSync(join(REPOSITORY, 'packages/frontend/mobile', vitest), join(root, path, vitest));
}

/**
 * Each run of the spec takes one of four rooms, as an integration spec takes a Redis
 * database, and nobody looks at three of the four fields.
 */
const ROOMS = {
  'src/order.ts': linesOf(
    'type Row = { id: string; note?: string; at?: string; by?: string };',
    'export const orderOf = (row: Row) => ({',
    '  id: row.id,',
    '  note: row.note,',
    '  at: row.at,',
    '  by: row.by,',
    '});',
  ),
  'src/__tests__/order.spec.ts': linesOf(
    "import { beforeAll, expect, it } from 'vitest';",
    "import { take } from '../../rooms.mjs';",
    "import { orderOf } from '../order';",
    'beforeAll(take);',
    "it('has its id', () => expect(orderOf({ id: 'a' }).id).toBe('a'));",
  ),
  'rooms.mjs': linesOf(
    "import { readdirSync, renameSync } from 'node:fs';",
    "const move = (room, from, to) => renameSync(from + '/' + room, to + '/' + room);",
    'export function take() {',
    "  const [room] = readdirSync('free');",
    "  if (!room) throw new Error('No free room left');",
    "  move(room, 'free', 'taken');",
    '}',
    'export function teardown() {',
    "  for (const room of readdirSync('taken')) move(room, 'taken', 'free');",
    '}',
  ),
  'free/1': '',
  'free/2': '',
  'free/3': '',
  'free/4': '',
  'taken/5': '',
};
const GIVEN_BACK = { ...ROOMS, 'vitest.config.ts': configWith({ globalSetup: './rooms.mjs' }) };

describe('testsProve', { concurrency: true, timeout: 60_000 }, () => {
  const { root, git, write, commit } = repository();
  const prove = (options) => proveIn(root, options);

  /**
   * Two packages, the second using the first as it would be built, with one gap
   * each, and a rule and a query that only an integration spec reaches.
   */
  before(() => {
    const config = configWith({});
    write(
      'packages/limits/package.json',
      manifest('@prove/limits', { exports: { '.': './dist/index.js' } }),
    );
    write('packages/limits/vitest.config.ts', config);
    write('packages/limits/src/index.ts', "export * from './limits';\nexport * from './other';\n");
    write('packages/limits/src/other.ts', 'export const other = () => 1;\n');
    write('apps/shop/package.json', manifest('shop', { dependencies: { '@prove/limits': '*' } }));
    write('apps/shop/vitest.config.ts', config);
    write('apps/shop/vitest.integration.config.ts', config);
    commit();

    write(
      'packages/limits/src/limits.ts',
      [
        'export const isFull = (count: number) => count >= 10;',
        'export const isOpen = (day: string) => day !== "sunday";',
        'export function unused(count: number) {',
        '  return count + 1;',
        '}',
      ].join('\n'),
    );
    write(
      'apps/shop/src/basket.ts',
      [
        "import { isFull } from '@prove/limits';",
        'export function add(items: string[], item: string) {',
        '  if (isFull(items.length)) throw new Error("full");',
        '  return { items: [...items, item], last: item };',
        '}',
      ].join('\n'),
    );
    write(
      'apps/shop/src/__tests__/basket.spec.ts',
      [
        "import { expect, it } from 'vitest';",
        "import { add } from '../basket';",
        "const many = (count: number) => Array.from({ length: count }, () => 'x');",
        "it('adds', () => expect(add([], 'a').items).toEqual(['a']));",
        "it('refuses past the limit', () => expect(() => add(many(12), 'a')).toThrow());",
      ].join('\n'),
    );
    write(
      'apps/shop/src/domain/discount.ts',
      'export const discountOf = (count: number) => (count > 5 ? 10 : 0);',
    );
    write(
      'apps/shop/src/database/baskets.ts',
      [
        'type Query = (sql: string) => string;',
        'export const openBaskets = (query: Query) =>',
        "  query('SELECT id FROM basket WHERE open = TRUE AND shop = 1');",
      ].join('\n'),
    );
    write(
      'apps/shop/src/__tests__/shop.integration.spec.ts',
      [
        "import { expect, it } from 'vitest';",
        "import { openBaskets } from '../database/baskets';",
        "import { discountOf } from '../domain/discount';",
        "it('reads open baskets', () => expect(openBaskets((sql) => sql)).toMatch(/WHERE open/));",
        "it('discounts', () => expect([5, 6].map(discountOf)).toEqual([0, 10]));",
      ].join('\n'),
    );
  });

  it('lists what no spec noticed, through a package that is not built, and leaves the files alone', async () => {
    const before = readFileSync(join(root, 'packages/limits/src/limits.ts'), 'utf8');
    const { text, found, isWhole } = await prove();

    assert.match(
      text,
      /limits\.ts:1 .*`>=` became `>`: every spec still passes \(basket\.spec\.ts\)/,
    );
    assert.match(text, /basket\.ts:4 .*dropped `last`: every spec still passes/);
    assert.match(text, /limits\.ts:2 .*no spec runs isOpen \(line 2\), unused \(line 3\)/);
    assert.doesNotMatch(text, /`if \(isFull\(items\.length\)\)` never holds/);
    assert.match(text, /discount\.ts:1 {2}no unit spec runs discountOf \(line 1\)/);
    assert.match(
      text,
      /Not tried.*\n.*baskets\.ts {2}openBaskets .*\(shop\.integration\.spec\.ts\)/,
    );
    assert.deepEqual({ found, isWhole }, { found: 4, isWhole: false });
    assert.equal(readFileSync(join(root, 'packages/limits/src/limits.ts'), 'utf8'), before);
    assert.equal(git('status', '--porcelain', '--', 'packages/limits/dist').toString(), '');
  });

  it('tries only the lines it is given, named from the repository wherever it is run', async () => {
    const { text, found } = await prove({ names: ['packages/limits/src/limits.ts:1-2'] });

    assert.match(text, /limits\.ts:1 .*`>=` became `>`: every spec still passes/);
    assert.match(text, /limits\.ts:2 .*no spec runs isOpen \(line 2\)\n/);
    assert.equal(found, 2);
    await assert.rejects(prove({ names: ['apps/shop/package.json'] }), /not production TypeScript/);
  });

  it('refuses lines that a file does not have, which would prove nothing', async () => {
    for (const lines of ['9000', '4-9', '2-1', '0-1']) {
      await assert.rejects(
        prove({ names: [`packages/limits/src/limits.ts:${lines}`] }),
        /limits\.ts has 5 lines/,
        lines,
      );
    }
  });

  it('says what the ceiling left out', async () => {
    const { text } = await prove({ max: 1 });
    assert.match(text, /\d less telling breaks not tried: raise --max \(now 1\) to try them\./);
    assert.match(text, /4 files, 1 break tried/);
  });

  it('tries a query with --integration, and still asks a unit spec for a rule', async () => {
    const { text, found, isWhole } = await prove({ integration: true });

    assert.match(
      text,
      /baskets\.ts:3 .*dropped the SQL condition `shop = 1`: every spec still passes \(shop\.integration\.spec\.ts\)/,
    );
    assert.match(text, /discount\.ts:1 {2}no unit spec runs discountOf \(line 1\)/);
    assert.doesNotMatch(text, /Not tried/);
    assert.deepEqual({ found, isWhole }, { found: 5, isWhole: true });
  });

  it('says so where only a fake answers a query, and not that --max would try it', async () => {
    const query = 'query("SELECT id FROM basket WHERE open = TRUE")';
    const { prove } = shopWith({
      'src/baskets.ts': linesOf(
        'type Query = (sql: string) => string[];',
        `export const openBaskets = (query: Query) => ${query};`,
        'export const oneBasket = (query: Query) => query("SELECT id FROM basket");',
      ),
      'src/__tests__/baskets.spec.ts': linesOf(
        "import { expect, it } from 'vitest';",
        "import { openBaskets } from '../baskets';",
        "it('reads', () => expect(openBaskets(() => ['a'])).toEqual(['a']));",
      ),
    });

    for (const integration of [false, true]) {
      const { text } = await prove({ names: ['apps/shop/src/baskets.ts:2'], integration });

      assert.match(
        text,
        /baskets\.ts:2 {2}only a fake answers it \(baskets\.spec\.ts\): no integration spec that was run asks/,
      );
      assert.doesNotMatch(text, /raise --max/);
    }
  });

  // Regression: every file of `database/` was a repository, whose specs need Postgres, and the mappers moved there.
  it('asks a unit spec about a mapper of `database/`, whose integration specs run it too', async () => {
    const spec = (says) =>
      linesOf(
        "import { expect, it } from 'vitest';",
        "import { basketOf } from '../database/basket.mapper';",
        says,
      );
    const { prove } = shopWith({
      'src/database/basket.mapper.ts': linesOf(
        'type Row = { id: string; note: string };',
        'export const basketOf = (row: Row) => ({ id: row.id, note: row.note });',
      ),
      'src/__tests__/basket.mapper.spec.ts': spec(
        "it('has its id', () => expect(basketOf({ id: 'a', note: '' }).id).toBe('a'));",
      ),
      'src/__tests__/baskets.integration.spec.ts': spec(
        "it('is read', () => expect(basketOf).toBeDefined());",
      ),
      'vitest.integration.config.ts': configWith({}),
    });

    const { text } = await prove();

    assert.match(text, /basket\.mapper\.ts:2 .*dropped `note`: .* \(basket\.mapper\.spec\.ts\)/);
    assert.match(text, /2 breaks tried, 1 noticed/);
  });

  it('gives back what the specs took and judges again, when there is no room left for one', async () => {
    const { prove } = shopWith(GIVEN_BACK);

    const { text, found, isWhole } = await prove();

    assert.match(text, /dropped any one of `note`, `at`, `by`: every spec still passes/);
    assert.match(text, /4 breaks tried, 1 noticed/);
    assert.deepEqual({ found, isWhole }, { found: 1, isWhole: true });
  });

  it('stops with the cause when a spec cannot start again, and says what is not judged', async () => {
    const { prove } = shopWith(ROOMS);

    const { text, isWhole } = await prove();

    assert.match(
      text,
      /vitest\.config\.ts stopped halfway: order\.spec\.ts now fails with nothing broken: No free room left\n/,
    );
    assert.match(text, /So nobody judged:\n {2}apps\/shop\/src\/order\.ts {2}1 break /);
    assert.match(text, /3 breaks tried, 1 noticed/);
    assert.equal(isWhole, false);
  });

  it('leaves an empty snapshot empty, and does not say that no spec runs what its spec ran', async () => {
    const spec = linesOf(
      "import { expect, it } from 'vitest';",
      "import { nameOf } from '../name';",
      "it('names', () => expect(nameOf({ name: 'a' })).toMatchInlineSnapshot());",
    );
    const { root, prove } = shopWith({
      'src/name.ts': "export const nameOf = (row: { name?: string }) => row.name ?? 'none';\n",
      'src/__tests__/name.spec.ts': spec,
    });

    const { text, found, isWhole } = await prove();

    assert.equal(readFileSync(join(root, 'apps/shop/src/__tests__/name.spec.ts'), 'utf8'), spec);
    assert.match(
      text,
      /Left out, since they fail with nothing broken:\n {2}name\.spec\.ts: Snapshot/,
    );
    assert.match(text, /So nobody judged:\n {2}apps\/shop\/src\/name\.ts {2}nameOf \(line 1\)/);
    assert.deepEqual({ found, isWhole }, { found: 0, isWhole: false });
  });

  // Regression: the phone app is on Vitest 3, where nothing could start, and its kit sets nothing.
  it('runs a package that is on Vitest 3 and has no settings, and rewrites none of its snapshots', async () => {
    const { root, write, prove } = shopWith({});
    write('packages/kit/package.json', manifest('@prove/kit'));
    putOnVitest3(root, 'packages/kit');
    const spec = linesOf(
      "import { expect, it } from 'vitest';",
      "import { labelOf } from '../label';",
      "it('labels', () => expect(labelOf(3)).toMatchInlineSnapshot('\"many\"'));",
    );
    write('packages/kit/src/__tests__/label.spec.ts', spec);
    write(
      'packages/kit/src/label.ts',
      "export const labelOf = (count: number) => (count > 2 ? 'many' : 'few');\n",
    );

    const { text, isWhole } = await prove();

    assert.match(
      text,
      /label\.ts:1 .*`>` became `>=`.*: every spec still passes \(label\.spec\.ts\)/,
    );
    assert.match(text, /3 breaks tried, 1 noticed/);
    assert.equal(isWhole, true);
    assert.equal(
      readFileSync(join(root, 'packages/kit/src/__tests__/label.spec.ts'), 'utf8'),
      spec,
    );
  });

  it('takes a worker that dies for a failure, also where the config ignores what nobody caught', async () => {
    const { prove } = shopWith({
      'vitest.config.ts': configWith({ dangerouslyIgnoreUnhandledErrors: true }),
      'src/gate.ts': linesOf(
        'export function pass(isOpen: boolean) {',
        "  if (isOpen) return 'passed';",
        "  process.kill(process.pid, 'SIGKILL');",
        '}',
      ),
      'src/__tests__/gate.spec.ts': linesOf(
        "import { expect, it } from 'vitest';",
        "import { pass } from '../gate';",
        "it('passes', () => expect(pass(true)).toBe('passed'));",
      ),
    });

    const { text, found } = await prove({ names: ['apps/shop/src/gate.ts:2'] });

    assert.match(text, /1 break tried, 1 noticed/);
    assert.equal(found, 0);
  });

  it('gives the same answer whatever ran before it, over whatever the files and the config were', async () => {
    const isFull = 'export const isFull = (count) => count >= 10 || count < 0;\n';
    const configCounting = (count) =>
      linesOf(
        "import { defineConfig } from 'vitest/config';",
        `const plugin = { name: 'count', transform: (text) => text.replace('COUNT', '${count}') };`,
        'export default defineConfig({ plugins: [plugin] });',
      );
    const { root, write, prove } = shopWith({
      'vitest.config.ts': configCounting('items.length'),
      'src/name.ts': "export const nameOf = (id: string) => id || 'none';\n",
      'src/basket.ts': linesOf(
        "import { hasRoom } from './stock';",
        'export function add(items: string[], item: string) {',
        "  if (!hasRoom(items)) throw new Error('full');",
        '  return [...items, item];',
        '}',
      ),
      'src/stock.ts': linesOf(
        "import { isFull } from '@prove/limits';",
        'export const hasRoom = (items: string[]) => !isFull(COUNT);',
      ),
      'src/__tests__/basket.spec.ts': linesOf(
        "import { expect, it } from 'vitest';",
        "import { add } from '../basket';",
        "import { nameOf } from '../name';",
        "it('adds', () => expect(add([], nameOf('a'))).toEqual(['a']));",
        "it('refuses', () => expect(() => add(Array(12).fill('a'), 'a')).toThrow());",
      ),
    });
    const limits = { main: './dist/index.js', type: 'module' };
    write('packages/limits/package.json', manifest('@prove/limits', limits));
    write('packages/limits/dist/index.js', isFull);
    write('packages/limits/src/index.ts', isFull.replace('(count)', '(count: number)'));
    mkdirSync(join(root, 'apps/shop/node_modules/@prove'), { recursive: true });
    symlinkSync(join(root, 'packages/limits'), join(root, 'apps/shop/node_modules/@prove/limits'));

    // This one reads the package from its build.
    await prove({ names: ['apps/shop/src/name.ts'] });
    renameSync(join(root, 'apps/shop/src/basket.ts'), join(root, 'apps/shop/src/basket.tsx'));
    const { text } = await prove({ names: ['packages/limits/src/index.ts'] });

    assert.match(text, /dropped `count < 0` from the condition.*: every spec still passes/);
    assert.match(text, /4 breaks tried, 2 noticed/);

    write('apps/shop/vitest.config.ts', configCounting('-items.length'));
    const configured = await prove({ names: ['packages/limits/src/index.ts'] });
    assert.match(
      configured.text,
      /dropped `count >= 10` from the condition.*: every spec still passes/,
    );
  });

  it('prints what the unit specs told, and ends with 2, when a server is not there', async () => {
    const { root } = shopWith({
      'src/baskets.ts': linesOf(
        'type Query = (sql: string) => string[];',
        'export const isOpen = (count: number) => count >= 1;',
        'export const openBaskets = (query: Query) => query("SELECT id FROM basket WHERE open");',
      ),
      'src/__tests__/baskets.spec.ts': linesOf(
        "import { expect, it } from 'vitest';",
        "import { isOpen } from '../baskets';",
        "it('is open', () => expect(isOpen(2)).toBe(true));",
      ),
      'src/__tests__/baskets.integration.spec.ts': linesOf(
        "import { expect, it } from 'vitest';",
        "import { openBaskets } from '../baskets';",
        "it('reads', () => expect(openBaskets(() => ['a'])).toEqual(['a']));",
      ),
      'src/domain/discount.ts':
        'export const discountOf = (count: number) => (count > 5 ? 10 : 0);\n',
      'src/__tests__/discount.integration.spec.ts': linesOf(
        "import { expect, it } from 'vitest';",
        "import { discountOf } from '../domain/discount';",
        "it('discounts', () => expect([5, 6].map(discountOf)).toEqual([0, 10]));",
      ),
      'vitest.integration.config.ts': configWith({ globalSetup: './servers.mjs' }),
      // What Node says where a name leads to several addresses.
      'servers.mjs': linesOf(
        "const errors = [new Error('connect ECONNREFUSED ::1:5432')];",
        'export function setup() {',
        '  throw new AggregateError(errors);',
        '}',
      ),
    });

    const { code, stdout } = await runCommand(root, '--integration').ended;

    assert.match(
      stdout,
      /baskets\.ts:2 .*`>=` became `>`: the specs that were tried still pass \(baskets\.spec\.ts\) \[not tried: baskets\.integration\.spec\.ts\]/,
    );
    assert.match(
      stdout,
      /vitest\.integration\.config\.ts could not run: connect ECONNREFUSED ::1:5432\n.*DB_HOST/,
    );
    assert.match(
      stdout,
      /So nobody judged:\n {2}apps\/shop\/src\/baskets\.ts {2}openBaskets .*\n\n/,
    );
    assert.match(stdout, /discount\.ts:1 {2}no unit spec runs discountOf \(line 1\)/);
    assert.doesNotMatch(stdout, /no spec runs/);
    assert.equal(code, 2);
  });

  it('ends with 1 when a line went unproved, and with 0 when there is none to prove', async () => {
    const { root, write } = shopWith({});
    const nothing = await runCommand(root).ended;
    assert.match(nothing.stdout, /^No line of production TypeScript to prove\.$/m);
    assert.equal(nothing.code, 0);

    write('apps/shop/src/name.ts', "export const nameOf = (id: string) => id || 'none';\n");
    const unproved = await runCommand(root).ended;
    assert.match(unproved.stdout, /name\.ts:1 .*no spec reaches nameOf/);
    assert.equal(unproved.code, 1);
  });

  const givesBackWhenToldToEnd = async (putOn) => {
    const { root } = shopWith({
      ...GIVEN_BACK,
      'src/order.ts': linesOf(
        'export function countTo(limit: number) {',
        '  for (let count = 0; ; count += 1) {',
        '    if (count >= limit) return count;',
        '  }',
        '}',
      ),
      'src/__tests__/order.spec.ts': linesOf(
        "import { appendFileSync } from 'node:fs';",
        "import { beforeAll, expect, it } from 'vitest';",
        "import { take } from '../../rooms.mjs';",
        "import { countTo } from '../order';",
        'beforeAll(take);',
        "it('counts', () => {",
        "  appendFileSync('started-by', process.ppid + '\\n');",
        '  expect(countTo(3)).toBe(3);',
        '});',
      ),
    });
    putOn?.(root, 'apps/shop');
    const shop = join(root, 'apps/shop');
    const startedBy = () => readFileSync(join(shop, 'started-by'), 'utf8').split('\n').slice(0, -1);
    const { child, scratch, ended } = runCommand(root);

    await until(() => existsSync(join(shop, 'started-by')) && startedBy().length === 2);
    const [lane] = startedBy();
    child.kill('SIGINT');
    process.kill(Number(lane), 'SIGTERM');
    await ended;

    await until(() => !isRunning(lane));
    assert.deepEqual(readdirSync(join(shop, 'taken')), []);
    assert.deepEqual(readdirSync(scratch), []);
  };

  it('gives back what a break that loops for ever holds, and leaves nothing, when told to end', () =>
    givesBackWhenToldToEnd());

  it('does so on Vitest 3 too, which cannot stop a test that has started', () =>
    givesBackWhenToldToEnd(putOnVitest3));
});

describe('testsProve, when the specs never come to their end', () => {
  it('says so, blames no line, and gives back what they took', async (t) => {
    const { root, prove } = shopWith({
      ...GIVEN_BACK,
      'src/__tests__/order.spec.ts': linesOf(
        "import { writeFileSync } from 'node:fs';",
        "import { beforeAll, it } from 'vitest';",
        "import { take } from '../../rooms.mjs';",
        "import { orderOf } from '../order';",
        'beforeAll(take);',
        "it('never ends', () => {",
        "  writeFileSync('started', '');",
        "  for (;;) orderOf({ id: 'a' });",
        '});',
      ),
    });
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const proving = prove();
    await until(() => existsSync(join(root, 'apps/shop/started')));
    t.mock.timers.tick(TEN_MINUTES_MS);

    const { text, isWhole } = await proving;

    assert.match(
      text,
      /vitest\.config\.ts could not run: its specs were not over after 10 minutes/,
    );
    assert.doesNotMatch(text, /no spec runs/);
    assert.equal(isWhole, false);
    assert.deepEqual(readdirSync(join(root, 'apps/shop/taken')), []);
  });
});

describe('whenQuiet', () => {
  it('lets a teardown go on for as long as it hears from somebody', async () => {
    const file = fileURLToPath(import.meta.url);
    let isQuiet = false;
    whenQuiet(20, () => {
      isQuiet = true;
    });

    const teardownEndsAt = Date.now() + 100;
    while (Date.now() < teardownEndsAt) await readFile(file);
    assert.equal(isQuiet, false);
    await until(() => isQuiet);
  });
});

describe('the modules kept from run to run', () => {
  const { root, write, commit } = repository();
  const cache = moduleCacheOf(root);
  const DAY_MS = 24 * 60 * 60_000;
  const hash = (letter) => letter.repeat(40);
  const setAge = (name, days) => {
    const then = new Date(Date.now() - days * DAY_MS);
    utimesSync(join(cache, name), then, then);
  };
  const keep = (name, days) => {
    write(join('node_modules/.cache/tests-prove', name), '');
    setAge(name, days);
  };

  it('are dropped once no run has read them for some days, at the start of a run, once a day', async () => {
    commit();
    write('apps/shop/src/name.ts', "export const nameOf = (id: string) => id || 'none';\n");
    keep(hash('a'), 4);
    keep(`.tmp-${hash('b')}`, 4);
    keep(hash('c'), 2);
    keep('_metadata.json', 4);

    await proveIn(root);
    assert.deepEqual(readdirSync(cache), ['.last-look', '_metadata.json', hash('c')]);

    keep(hash('a'), 4);
    dropUnused(root);
    assert.ok(existsSync(join(cache, hash('a'))));

    setAge('.last-look', 1);
    dropUnused(root);
    assert.ok(!existsSync(join(cache, hash('a'))));
  });
});

const TEN_MINUTES_MS = 10 * 60_000;
const PATIENCE_MS = 20_000;

async function until(holds) {
  const deadline = Date.now() + PATIENCE_MS;
  while (!holds()) {
    assert.ok(Date.now() < deadline, `never came true: ${holds}`);
    await sleep(20);
  }
}

/** Whether a process still runs; one that ended and waits for its parent to ask does not. */
function isRunning(pid) {
  const { stdout } = spawnSync('ps', ['-o', 'stat=', '-p', pid], { encoding: 'utf8' });
  return /^[^Z]/.test(stdout.trim());
}

/** The command as a person starts it, with a place of its own for temporary files. */
function runCommand(root, ...args) {
  const scratch = mkdtempSync(join(SCRATCH, 'tmp-'));
  const child = spawn(
    process.execPath,
    [
      join(REPOSITORY, 'scripts/review/tests-prove.mjs'),
      ...['--root', root, '--base', 'HEAD', '--lanes', '1', ...args],
    ],
    { env: { ...process.env, TMPDIR: scratch }, stdio: ['ignore', 'pipe', 'inherit'] },
  );
  let stdout = '';
  child.stdout.on('data', (chunk) => {
    stdout += chunk;
  });
  return { child, scratch, ended: once(child, 'close').then(([code]) => ({ code, stdout })) };
}
