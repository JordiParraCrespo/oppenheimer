/**
 * The public surface of backend-error-reporting, built and required in a fresh
 * process, loads no TypeORM: what it takes from `@oppenheimer/backend-ddd`
 * comes from `/domain`. The regression it catches is one import of that
 * package's root, which brings every TypeORM module into each consumer.
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const PACKAGE_DIR = resolve(__dirname, '..', '..');
let dist = '';

function typeormFilesLoadedBy(entry: string): string[] {
  const source =
    'require(process.argv[1]); console.log(JSON.stringify(Object.keys(require.cache)));';
  const output = execFileSync(process.execPath, ['-e', source, entry], {
    cwd: PACKAGE_DIR,
    encoding: 'utf8',
  });
  return (JSON.parse(output) as string[]).filter((file) => file.includes('/node_modules/typeorm/'));
}

beforeAll(() => {
  mkdirSync(join(PACKAGE_DIR, 'node_modules'), { recursive: true });
  dist = mkdtempSync(join(PACKAGE_DIR, 'node_modules', '.loads-no-persistence-'));
  const tsc = createRequire(join(PACKAGE_DIR, 'package.json')).resolve(
    '@oppenheimer/tsconfig/tsc-native.mjs',
  );
  execFileSync(process.execPath, [tsc, '-p', 'tsconfig.json', '--outDir', dist], {
    cwd: PACKAGE_DIR,
    encoding: 'utf8',
  });
}, 300_000);

afterAll(() => {
  if (dist) rmSync(dist, { recursive: true, force: true });
});

describe('@oppenheimer/backend-error-reporting, built', { timeout: 60_000 }, () => {
  it('loads no TypeORM', () => {
    expect(typeormFilesLoadedBy(join(dist, 'index.js')).slice(0, 5)).toEqual([]);
  });

  it('is read by a trace that sees TypeORM behind the ddd root', () => {
    expect(typeormFilesLoadedBy('@oppenheimer/backend-ddd')).not.toEqual([]);
  });
});
