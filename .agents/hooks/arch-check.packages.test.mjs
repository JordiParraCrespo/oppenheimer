// The architecture hook, held to the packages of the repository: it reads in the
// `arch` script of each which folders to cruise. A change that touches no hook can
// break that, so `pnpm check:practices` runs this file on every branch.
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { discoverPackages } from './arch-check.mjs';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));

describe('the `arch` script of a package', () => {
  const FORM = 'depcruise <folders> --config .dependency-cruiser.cjs --output-type err-long';
  const packages = discoverPackages(ROOT);

  // The phone app has no `src/`, which the hook cruises where it finds no folder in the script.
  it('names first the folders that it cruises', () => {
    const named = packages.flatMap(({ dir, folders }) => folders.map((name) => join(dir, name)));
    assert.deepEqual(
      named.filter((folder) => !existsSync(join(ROOT, folder))),
      [],
      `write it as: ${FORM}`,
    );
  });

  it('prints the long report, which says what to do instead', () => {
    const scriptOf = ({ dir }) =>
      JSON.parse(readFileSync(join(ROOT, dir, 'package.json'), 'utf8')).scripts.arch;
    const short = packages.filter((pkg) => !scriptOf(pkg)?.includes('--output-type err-long'));
    assert.deepEqual(
      short.map(({ dir }) => dir),
      [],
      `write it as: ${FORM}`,
    );
  });
});
