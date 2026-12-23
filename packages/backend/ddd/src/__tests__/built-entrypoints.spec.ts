/**
 * The package's entrypoints as a consumer loads them: built with its own
 * tsconfig into a scratch package, then required and imported by name in a
 * fresh process that lists every module it loaded. The regressions it catches:
 * `./domain` or `./paging` loading TypeORM (or any package) once compiled,
 * which a walk of the source cannot prove, a missing export map entry, and a
 * subpath handing out its own copy of a class. The root and `./persistence`
 * do load TypeORM, which shows the trace can see it.
 */
import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const PACKAGE_DIR = resolve(__dirname, '..', '..');
const NAME = '@oppenheimer/backend-ddd';

let scratch = '';

/** Runs `source` in a process of its own, beside the built package; answers the JSON it printed. */
function run<T>(source: string, type: 'commonjs' | 'module' = 'commonjs'): T {
  const args = [`--input-type=${type}`, '-e', source];
  return JSON.parse(execFileSync(process.execPath, args, { cwd: scratch, encoding: 'utf8' })) as T;
}

/** The npm packages a fresh process has loaded once it required `entry`. */
function packagesLoadedBy(entry: string): string[] {
  const files = run<string[]>(
    `require('${entry}'); console.log(JSON.stringify(Object.keys(require.cache)));`,
  );
  expect(files.length).toBeGreaterThan(0);
  const built = join(scratch, 'node_modules', NAME, 'dist');
  return [
    ...new Set(
      files
        .filter((file) => !file.startsWith(built))
        .map((file) => file.replace(/^.*\/node_modules\/((?:@[^/]+\/)?[^/]+)\/.*$/, '$1')),
    ),
  ];
}

beforeAll(() => {
  mkdirSync(join(PACKAGE_DIR, 'node_modules'), { recursive: true });
  scratch = mkdtempSync(join(PACKAGE_DIR, 'node_modules', '.built-entrypoints-'));
  const target = join(scratch, 'node_modules', NAME);
  mkdirSync(target, { recursive: true });
  cpSync(join(PACKAGE_DIR, 'package.json'), join(target, 'package.json'));
  const tsc = createRequire(join(PACKAGE_DIR, 'package.json')).resolve('typescript/bin/tsc');
  execFileSync(process.execPath, [tsc, '-p', 'tsconfig.json', '--outDir', join(target, 'dist')], {
    cwd: PACKAGE_DIR,
    encoding: 'utf8',
  });
}, 300_000);

afterAll(() => {
  if (scratch) rmSync(scratch, { recursive: true, force: true });
});

describe('the built entrypoints', { timeout: 60_000 }, () => {
  it.each([`${NAME}/domain`, `${NAME}/paging`])('%s loads no package at all', (entry) => {
    expect(packagesLoadedBy(entry)).toEqual([]);
  });

  it.each([NAME, `${NAME}/persistence`])('%s loads TypeORM, so the trace sees it', (entry) => {
    expect(packagesLoadedBy(entry)).toContain('typeorm');
  });

  it('hand out one binding per name, whichever is loaded first and by require or import', () => {
    const sameAsRoot = `
      const differing = [domain, paging, persistence].flatMap((entry) =>
        Object.keys(entry)
          .filter((name) => name !== 'default' && name !== 'module.exports' && entry[name] !== root[name]));
      let refused;
      try { paging.listCursorOf('a').decode('x'); } catch (error) { refused = error; }
      console.log(JSON.stringify({ differing, refusedAsRoot: refused instanceof root.ArgumentInvalidException }));`;
    const expected = { differing: [], refusedAsRoot: true };

    expect(
      run(`
        const paging = require('${NAME}/paging');
        const domain = require('${NAME}/domain');
        const persistence = require('${NAME}/persistence');
        const root = require('${NAME}');${sameAsRoot}`),
    ).toEqual(expected);
    expect(
      run(
        `
        import * as paging from '${NAME}/paging';
        import * as domain from '${NAME}/domain';
        import * as persistence from '${NAME}/persistence';
        import * as root from '${NAME}';${sameAsRoot}`,
        'module',
      ),
    ).toEqual(expected);
  });
});
