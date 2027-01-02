import assert from 'node:assert/strict';
import { test } from 'node:test';
import { hitsIn } from '../support/harness.mjs';
import practice from './misplaced-env-file.mjs';

const areHits = (paths) =>
  hitsIn(practice, Object.fromEntries(paths.map((path) => [path, 'VITE_API_URL=\n'])));

test('an env file in a package, or in any other folder, is a hit', () => {
  const misplaced = [
    'apps/api/.env.example',
    'apps/web/.env.development',
    'docker/.env',
    'e2e/.env.test.example',
    'packages/shared/.env.example',
  ];
  assert.deepEqual(
    areHits(misplaced),
    misplaced.map((path) => `${path}:1`),
  );
});

test('the one at the root is not, nor is a file that is called something else', () => {
  const allowed = [
    '.env.example',
    'apps/api/src/config/env.ts',
    'apps/mobile/.envrc',
    'apps/mobile/types/env.d.ts',
    'deploy/dev/config/api.env.example',
  ];
  assert.deepEqual(areHits(allowed), []);
});

test('nor is one that a test or an eval is run on', () => {
  const triedOn = [
    'apps/runner/internal/previews/testdata/.env',
    'packages/env/fixtures/.env.local',
    'packages/env/src/__fixtures__/.env',
    'scripts/evals/bot-home/base/.env.example',
  ];
  assert.deepEqual(areHits(triedOn), []);
});
