import assert from 'node:assert/strict';
import { test } from 'node:test';
import { linesIn } from '../support/harness.mjs';
import practice from './clock-not-injected.mjs';

const HANDLER = 'apps/api/src/tokens/commands/revoke-token/revoke-token.command-handler.ts';
const at = (text, path = HANDLER) => linesIn(practice, path, text);

test('each way to ask the system for the time is a hit in the API', () => {
  assert.deepEqual(
    at('const a = new Date();\nconst b = Date.now();\nconst c = Time.now();'),
    [1, 2, 3],
  );
  assert.deepEqual(at('const find = (now: Date = new Date()) => now;'), [1]);
  assert.deepEqual(at('const a = new Date;\nconst b = globalThis.Date.now();'), [1, 2]);
});

test('one that a handler compares or hands to a call is a hit too', () => {
  assert.deepEqual(at('const due = tokens.filter((t) => t.expiresAt <= new Date());'), [1]);
  assert.deepEqual(at('const ids = await this.tokens.revokePinnedTo(id, new Date());'), [1]);
});

test('the system clock handed on, or imported beside `Clock`, is a hit', () => {
  assert.deepEqual(at('class A { constructor(private now: () => number = Date.now) {} }'), [1]);
  assert.deepEqual(
    at("import { Clock, systemClock as clock } from '@oppenheimer/backend-core';"),
    [1],
  );
});

test('an instant from the clock, one that is converted and time that passes are not', () => {
  assert.deepEqual(
    at(`const now = this.clock.now().toDate();
const reset = new Date(event.resetAt);
const started = performance.now();`),
    [],
  );
});

test('a stamp in the domain is a hit, and what a rule works out is left to clock-in-domain', () => {
  const entity = 'apps/api/src/tokens/domain/token.entity.ts';
  assert.deepEqual(at('class A { rename() { this.setUpdatedAt(new Date()); } }', entity), [1]);
  assert.deepEqual(at('const isOver = (at: Date) => at <= new Date();', entity), []);
});

test('a spec, the seed and the code outside the API are left alone', () => {
  for (const path of [
    'apps/api/src/tokens/__tests__/token.entity.spec.ts',
    'apps/api/src/database/seed.ts',
    'packages/backend/core/src/upstream/upstream-budget.ts',
    'apps/web/src/tokens/token-row.tsx',
  ])
    assert.deepEqual(at('const now = new Date();', path), [], path);
});
