import assert from 'node:assert/strict';
import { test } from 'node:test';
import practice from './repeated-pattern.mjs';
import { hitsIn } from './support/harness.mjs';

const DEPENDS_ON_SHARED = '{ "dependencies": { "@oppenheimer/shared": "workspace:*" } }';
const PACKAGES = {
  'packages/shared/package.json': '{ "name": "@oppenheimer/shared" }',
  'packages/agents-sdk/package.json': '{ "name": "@oppenheimer/agents-sdk" }',
  'apps/api/package.json': DEPENDS_ON_SHARED,
  'apps/web/package.json': DEPENDS_ON_SHARED,
};

const API = 'apps/api/src/bots/domain/bot-day.policy.ts';
const WEB = 'apps/web/src/features/stats/lib/day.ts';
const SHARED = 'packages/shared/src/schemas/scalars.ts';

const DAY = String.raw`/^\d{4}-\d{2}-\d{2}$/`;
const isDay = `const isDay = (text: string) => ${DAY}.test(text);`;

const hits = (files) => hitsIn(practice, { ...PACKAGES, ...files });

test('a long pattern in two files that can import one is a hit in both', () => {
  assert.deepEqual(hits({ [API]: isDay, [WEB]: `\n${isDay}` }), [`${API}:1`, `${WEB}:2`]);
  const neighbour = 'apps/api/src/tasks/domain/task-day.policy.ts';
  assert.deepEqual(hits({ [API]: isDay, [neighbour]: isDay }), [`${API}:1`, `${neighbour}:1`]);
});

test('an exported pattern that its copies can import is the original, and no hit itself', () => {
  const original = `export const calendarDateSchema = z.string().regex(${DAY});`;
  assert.deepEqual(hits({ [SHARED]: original, [API]: isDay }), [`${API}:1`]);
  const sameModule = 'apps/api/src/bots/day.dto.ts';
  assert.deepEqual(hits({ [sameModule]: original, [API]: isDay }), [`${API}:1`]);
  const otherModule = 'apps/api/src/tasks/day.dto.ts';
  assert.deepEqual(hits({ [otherModule]: original, [API]: isDay }), [
    `${API}:1`,
    `${otherModule}:1`,
  ]);
});

test('so is a function of that one line, and a longer one only holds a copy', () => {
  const oneLine = `export function isDate(text: string) {\n  return ${DAY}.test(text);\n}`;
  assert.deepEqual(hits({ [SHARED]: oneLine, [API]: isDay }), [`${API}:1`]);
  const longer = oneLine.replace('return', 'track(text);\n  return');
  assert.deepEqual(hits({ [SHARED]: longer, [API]: isDay }), [`${API}:1`, `${SHARED}:3`]);
});

test('a pattern shared keeps inside a file or a schema is a hit there too: nobody can import it', () => {
  const inside = `export const botSchema = z.object({ day: z.string().regex(${DAY}) });`;
  assert.deepEqual(hits({ [SHARED]: inside, [API]: isDay }), [`${API}:1`, `${SHARED}:1`]);
  assert.deepEqual(hits({ [SHARED]: isDay, [API]: isDay }), [`${API}:1`, `${SHARED}:1`]);
});

test('a short pattern, a second use in one file and other flags are left alone', () => {
  const trim = String.raw`const trim = (path: string) => path.replace(/^\/+|\/+$/g, '');`;
  assert.deepEqual(hits({ [API]: trim, [WEB]: trim }), []);
  assert.deepEqual(hits({ [API]: `${isDay}\n${isDay}` }), []);
  assert.deepEqual(hits({ [API]: isDay, [WEB]: isDay.replace('$/', '$/m') }), []);
});

test('files with no place in common are left alone', () => {
  const sdk = 'packages/agents-sdk/src/day.ts';
  assert.deepEqual(hits({ [API]: isDay, [sdk]: isDay }), []);
});

test('a spec, or a script a package runs, may write a pattern again', () => {
  const spec = 'apps/api/src/bots/domain/bot-day.policy.spec.ts';
  const script = 'apps/web/scripts/days.mjs';
  assert.deepEqual(hits({ [API]: isDay, [spec]: isDay, [script]: isDay }), []);
});
