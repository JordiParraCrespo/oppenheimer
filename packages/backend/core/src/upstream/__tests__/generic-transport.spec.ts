/**
 * The transport every integration shares imports no provider's module: what is
 * directly in `src/upstream/` reaches nothing in a directory under it, by any
 * path and type-only imports included. The regression it catches is a
 * provider's reasons read inside the limiter, which each other provider would
 * then run.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { preProcessFile } from 'typescript';
import { describe, expect, it } from 'vitest';

const SRC = resolve(__dirname, '..', '..');
const UPSTREAM = join(SRC, 'upstream');

/** Every source file `entry` reaches through relative imports, itself included. */
function reachedFrom(entry: string, seen = new Set<string>()): Set<string> {
  if (seen.has(entry)) return seen;
  seen.add(entry);
  for (const { fileName } of preProcessFile(readFileSync(entry, 'utf8')).importedFiles) {
    if (!fileName.startsWith('.')) continue;
    const base = resolve(dirname(entry), fileName);
    const file = [`${base}.ts`, join(base, 'index.ts')].find((path) => existsSync(path));
    if (!file) throw new Error(`${relative(SRC, entry)} imports ${fileName}, found nowhere`);
    reachedFrom(file, seen);
  }
  return seen;
}

const providerFilesFrom = (entry: string): string[] =>
  [...reachedFrom(entry)]
    .filter((file) => dirname(file).startsWith(join(UPSTREAM, '/')))
    .map((file) => relative(UPSTREAM, file))
    .sort();

const shared = readdirSync(UPSTREAM, { withFileTypes: true })
  .filter((entry) => entry.isFile() && entry.name.endsWith('.ts'))
  .map((entry) => entry.name);

describe('the shared transport', () => {
  it.each(shared)('%s reaches no provider’s module', (name) => {
    expect(providerFilesFrom(join(UPSTREAM, name))).toEqual([]);
  });

  it('is read by a walk that finds the transport, and Google behind the package root', () => {
    expect(shared).toEqual(expect.arrayContaining(['upstream-fetch.ts', 'upstream-limiter.ts']));
    expect(providerFilesFrom(join(SRC, 'index.ts'))).toEqual([
      'google/google-id-token.ts',
      'google/google-oauth.client.ts',
      'google/google-quota.ts',
    ]);
  });
});
