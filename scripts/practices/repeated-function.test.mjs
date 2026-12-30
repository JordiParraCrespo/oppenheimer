import assert from 'node:assert/strict';
import { test } from 'node:test';
import practice from './repeated-function.mjs';
import { hitsIn, saidIn } from './support/harness.mjs';

const DEPENDS_ON_SHARED = '{ "dependencies": { "@oppenheimer/shared": "workspace:*" } }';
const PACKAGES = {
  'packages/shared/package.json': '{ "name": "@oppenheimer/shared" }',
  'packages/agents-sdk/package.json': '{ "name": "@oppenheimer/agents-sdk" }',
  'apps/api/package.json': DEPENDS_ON_SHARED,
  'apps/web/package.json': DEPENDS_ON_SHARED,
};

const MAIL = 'apps/api/src/mail/infrastructure/gmail.gateway.ts';
const SLACK = 'apps/api/src/slack/infrastructure/slack.gateway.ts';
const SHARED = 'packages/shared/src/json/index.ts';

const recordOf = `function recordOf(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null
    ? (value as Record<string, unknown>)
    : {};
}`;

const hits = (files) => hitsIn(practice, { ...PACKAGES, ...files });

test('a function written again is a hit in both, whatever each is called', () => {
  const renamed = recordOf.replace('recordOf', 'obj');
  assert.deepEqual(hits({ [MAIL]: recordOf, [SLACK]: `\n${renamed}` }), [
    `${MAIL}:1`,
    `${SLACK}:2`,
  ]);
  assert.deepEqual(
    saidIn(practice, { ...PACKAGES, [MAIL]: recordOf, [SLACK]: renamed })[0],
    `\`recordOf\` is \`obj\` of ${SLACK} again`,
  );
});

test('its comments, its layout and whether it is exported make no difference', () => {
  const other = `/** The fields. */\nexport function recordOf(value: unknown): Record<string, unknown> {
  // An answer from outside.

  return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {};
}`;
  assert.deepEqual(hits({ [MAIL]: recordOf, [SLACK]: other }), [`${MAIL}:1`, `${SLACK}:2`]);
});

test('an arrow at the top of a file counts, on one line or on several', () => {
  const short = `const cents = (value: number | null) => (value === null ? null : Math.round(value));`;
  const long = `const cents = (value: number | null) =>\n  value === null ? null : Math.round(value * 1_000);`;
  for (const arrow of [short, long]) {
    assert.deepEqual(hits({ [MAIL]: arrow, [SLACK]: arrow }), [`${MAIL}:1`, `${SLACK}:1`]);
  }
});

test('one that is exported where the others can import it is the original, and no hit itself', () => {
  assert.deepEqual(hits({ [SHARED]: `export ${recordOf}`, [MAIL]: recordOf }), [`${MAIL}:1`]);
  assert.deepEqual(hits({ [SHARED]: `export ${recordOf}`, [MAIL]: `export ${recordOf}` }), [
    `${MAIL}:1`,
  ]);
  const sameModule = 'apps/api/src/mail/infrastructure/gmail-json.util.ts';
  assert.deepEqual(hits({ [sameModule]: `export ${recordOf}`, [MAIL]: recordOf }), [`${MAIL}:1`]);
  // Another module's is no place to import it from.
  assert.deepEqual(hits({ [SLACK]: `export ${recordOf}`, [MAIL]: recordOf }), [
    `${MAIL}:1`,
    `${SLACK}:1`,
  ]);
});

test('two exported in one module are a hit in both: neither is the original', () => {
  const sameModule = 'apps/api/src/mail/infrastructure/gmail-json.util.ts';
  assert.deepEqual(hits({ [sameModule]: `export ${recordOf}`, [MAIL]: `export ${recordOf}` }), [
    `${sameModule}:1`,
    `${MAIL}:1`,
  ]);
});

test('the same words over another table, limit or import are another function', () => {
  const words = `function promptText(id: string): string {\n  return fill(id, PROMPTS[id] ?? '', LIMIT);\n}`;
  const imports = (from) => `import { PROMPTS } from '${from}';\n${words}`;
  assert.deepEqual(hits({ [MAIL]: imports('./prompts'), [SLACK]: imports('./prompts') }), []);
  assert.deepEqual(
    hits({ [MAIL]: `const LIMIT = 5;\n${words}`, [SLACK]: `const LIMIT = 10;\n${words}` }),
    [],
  );
  assert.deepEqual(
    hits({ [MAIL]: `const LIMIT = 5;\n${words}`, [SLACK]: `const LIMIT = 5;\n${words}` }),
    [`${MAIL}:2`, `${SLACK}:2`],
  );
  assert.deepEqual(hits({ [MAIL]: imports('../../prompts'), [SLACK]: imports('../../prompts') }), [
    `${MAIL}:2`,
    `${SLACK}:2`,
  ]);
});

test('a copy of a function of shared is one, though shared names its own types by path', () => {
  const body = `function nameOf(problem: Problem): string {\n  return problem.title ?? problem.type ?? 'unknown';\n}`;
  assert.deepEqual(
    hits({
      'packages/shared/src/types/problem.ts': `import type { Problem } from './wire.js';\nexport ${body}`,
      [MAIL]: `import type { Problem } from '@oppenheimer/shared';\n${body}`,
    }),
    [`${MAIL}:2`],
  );
});

test('overloads, a step of one line and what is no function are left alone', () => {
  const overload = `export function promptText(id: PlainPromptId, values?: undefined): string;`;
  assert.deepEqual(hits({ [MAIL]: overload, [SLACK]: overload }), []);
  const step = `const idOf = (row: Row) => row.id;`;
  assert.deepEqual(hits({ [MAIL]: step, [SLACK]: step }), []);
  const options = `const OPTIONS = { retries: 3, backoffMs: 200, timeoutMs: 5_000, jitter: true };`;
  assert.deepEqual(hits({ [MAIL]: options, [SLACK]: options }), []);
});

test('files with no place in common, a spec and a file for another platform are left alone', () => {
  const sdk = 'packages/agents-sdk/src/json.ts';
  const spec = 'apps/api/src/slack/__tests__/slack.gateway.spec.ts';
  assert.deepEqual(hits({ [MAIL]: recordOf, [sdk]: recordOf, [spec]: recordOf }), []);
  const picker = 'apps/web/src/lib/picker';
  assert.deepEqual(hits({ [`${picker}.ts`]: recordOf, [`${picker}.ios.ts`]: recordOf }), []);
});
