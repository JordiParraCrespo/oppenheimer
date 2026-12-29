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

  // What breaks this: `|| true`, an option that leaves files out or takes them as known, a few folders
  // of `src/` in its place, or the short report, which does not say what to do instead.
  it('is written in this form and no other, over all of `src/` where there is one', () => {
    const scriptOf = ({ dir }) =>
      JSON.parse(readFileSync(join(ROOT, dir, 'package.json'), 'utf8')).scripts.arch;
    const formOf = ({ dir, folders }) =>
      FORM.replace('<folders>', existsSync(join(ROOT, dir, 'src')) ? 'src' : folders.join(' '));
    const others = packages.filter((pkg) => scriptOf(pkg) !== formOf(pkg));
    assert.deepEqual(
      others.map(({ dir }) => dir),
      [],
      `write it as: ${FORM}`,
    );
  });
});
