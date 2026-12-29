// The hook that a cloud session of this repository runs is a copy of the one that the
// console hands out. A change to this copy alone runs no test of the console's, so
// `pnpm check:dependency-map` runs this file on every branch.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { it } from 'node:test';

const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');

// Not a link: the hook runs only when the path it was started by is its own
// (`isEntry`), and a link's is not.
it('the cloud chat hook is the one that the console hands out, byte for byte', () => {
  assert.ok(
    read('.claude/hooks/oppenheimer-cloud-chat.mjs') === read('apps/web/public/cloud-chat-hook.mjs'),
    'a change landed in one copy only: copy it over the other',
  );
});
