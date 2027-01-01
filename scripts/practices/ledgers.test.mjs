/**
 * A ledger whose practice is gone holds nothing back. The other tests of the
 * practices do not run for a branch that only lowers a ledger (`isTool` in
 * `scripts/ci/selection.mjs`), so what reads the ledgers is in a file of its own,
 * and `pnpm check:practices` runs it on every branch.
 */
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { loadPractices } from '../checks/repo/practices.mjs';

test('every ledger belongs to a practice', async () => {
  const own = (await loadPractices()).map(({ id, area }) => join(area, `${id}.ledger.json`));
  const files = readdirSync(import.meta.dirname, { recursive: true });
  assert.deepEqual(
    files.filter((file) => file.endsWith('.ledger.json') && !own.includes(file)),
    [],
  );
});
