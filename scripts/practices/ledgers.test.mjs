/**
 * A ledger whose practice is gone holds nothing back. The other tests of the
 * practices do not run for a branch that only lowers a ledger (`isTool` in
 * `scripts/ci/selection.mjs`), so what reads the ledgers is in a file of its own,
 * and `pnpm check:practices` runs it on every branch.
 */
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { test } from 'node:test';
import { loadPractices } from '../checks/repo/practices.mjs';

test('every ledger belongs to a practice', async () => {
  const ids = (await loadPractices()).map(({ id }) => `${id}.ledger.json`);
  const files = readdirSync(new URL('.', import.meta.url));
  assert.deepEqual(
    files.filter((file) => file.endsWith('.ledger.json') && !ids.includes(file)),
    [],
  );
});
