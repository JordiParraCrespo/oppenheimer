import assert from 'node:assert/strict';
import { test } from 'node:test';
import { hitsIn, saidIn } from '../support/harness.mjs';
import practice from './repeated-function.mjs';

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

test('the names of its parameters make no difference, and their order and types do', () => {
  const other = recordOf.replaceAll('value', 'input');
  assert.deepEqual(hits({ [MAIL]: recordOf, [SLACK]: other }), [`${MAIL}:1`, `${SLACK}:1`]);
  const less = (first, second) =>
    `const lessOf = (${first}: number, ${second}: number) => Math.max(0, Math.round(${first} - ${second}));`;
  assert.deepEqual(hits({ [MAIL]: less('total', 'part'), [SLACK]: less('all', 'some') }), [
    `${MAIL}:1`,
    `${SLACK}:1`,
  ]);
  const turned = `const lessOf = (total: number, part: number) => Math.max(0, Math.round(part - total));`;
  assert.deepEqual(hits({ [MAIL]: less('total', 'part'), [SLACK]: turned }), []);
  assert.deepEqual(
    hits({ [MAIL]: recordOf, [SLACK]: other.replace('input: unknown', 'input: object') }),
    [],
  );
});

test('what a template says counts, also where it stands at the first column', () => {
  const asks = (table) =>
    `function wakePrompt(event: Wake, note: string): string {\n  return \`\${noteOf(note)}\n\n\${${table}[event.state]}\`;\n}`;
  assert.deepEqual(hits({ [MAIL]: asks('MAIL_ASKS'), [SLACK]: asks('SLACK_ASKS') }), []);
  assert.deepEqual(hits({ [MAIL]: asks('ASKS'), [SLACK]: asks('ASKS') }), [
    `${MAIL}:1`,
    `${SLACK}:1`,
  ]);
  const key = (kind) =>
    `function itemKey(${kind}: { id: string; botId: string }): string {\n  return \`${kind}:\${${kind}.botId}:\${${kind}.id}\`;\n}`;
  assert.deepEqual(hits({ [MAIL]: key('run'), [SLACK]: key('approval') }), []);
  const says = (what) =>
    `const sayOf = (${what}: string, note: string) => \`The ${what} is \${${what}}, \${note}\`;`;
  assert.deepEqual(hits({ [MAIL]: says('host'), [SLACK]: says('session') }), []);
  for (const quote of ["'", '"']) {
    const said = (what) =>
      `const sayOf = (${what}: string, note: string) => ${quote}The ${what} (is ${quote} + ${what} + note;`;
    assert.deepEqual(hits({ [MAIL]: said('host'), [SLACK]: said('session') }), []);
  }
});

test('the names of the fields it answers count, though a parameter has the same', () => {
  const rowOf = (id) =>
    `const rowOf = (${id}: string) => ({ ${id}, deletedAt: null, version: 1 });`;
  assert.deepEqual(hits({ [MAIL]: rowOf('userId'), [SLACK]: rowOf('botId') }), []);
  const keyed = (id) => `const rowOf = (${id}: string) => ({ ${id}: ${id}.trim(), version: 1 });`;
  assert.deepEqual(hits({ [MAIL]: keyed('userId'), [SLACK]: keyed('botId') }), []);
  const last = (id) =>
    `const rowOf = (${id}: string) => ({ version: 1, make: () => ({ ${id} }) });`;
  assert.deepEqual(hits({ [MAIL]: last('userId'), [SLACK]: last('botId') }), []);
  const read = (id) =>
    `const readOf = (${id}: string, row: Row) => [${id}.trim(), row.${id}, row.version];`;
  assert.deepEqual(hits({ [MAIL]: read('userId'), [SLACK]: read('botId') }), []);
  const typed = (id) =>
    `function readOf(${id}: string): { ${id}?: string } {\n  return JSON.parse(readIt(${id}));\n}`;
  assert.deepEqual(hits({ [MAIL]: typed('userId'), [SLACK]: typed('botId') }), []);
  const same = (id) => `const rowOf = (${id}: string) => ({ id: ${id}, call: make(1, ${id}, 2) });`;
  assert.deepEqual(hits({ [MAIL]: same('userId'), [SLACK]: same('botId') }), [
    `${MAIL}:1`,
    `${SLACK}:1`,
  ]);
});

test('a pattern with a quote or a bracket in it, and a parameter spread, hide no copy', () => {
  const bare = (text) =>
    `const bareOf = (${text}: string) => ${text}.replace(/[\`'(]/g, '').concat(${text}.trim());`;
  const all = (rows) =>
    `const allOf = (${rows}: Row[], one: Row) => orderedByName([...${rows}, one]);`;
  const isQuoted = (text) =>
    `const isQuoted = (${text}: string) => /^['"\`]/.test(${text}) || ${text}.endsWith('quoted');`;
  const quoteOf = (text) =>
    `function quoteOf(${text}: string) {\n  return /'/.exec(${text})?.index ?? ${text}.length;\n}`;
  for (const [one, other] of [
    [bare('value'), bare('input')],
    [isQuoted('value'), isQuoted('input')],
    [quoteOf('value'), quoteOf('input')],
    [all('rows'), all('items')],
  ]) {
    // What stands below each is its own.
    const files = { [MAIL]: `${one}\nconst LIMIT = 5;`, [SLACK]: `${other}\nconst PAGE = 'a';` };
    assert.deepEqual(hits(files), [`${MAIL}:1`, `${SLACK}:1`]);
  }
});

test('a parameter that JSX is given or says, and one a comment names, hide no copy', () => {
  const icon = (text) =>
    `const iconOf = (${text}: string) => <Mark provider={${text}} size={16}>{${text}}</Mark>; // the ${text}`;
  const files = { [MAIL]: icon('name'), [SLACK]: icon('id') };
  assert.deepEqual(hits(files), [`${MAIL}:1`, `${SLACK}:1`]);
});

test('its comments, its layout and whether it is exported make no difference', () => {
  const other = `/** The fields. */\nexport function recordOf(value: unknown): Record<string, unknown> {
  // An answer from outside.

  return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {};
}`;
  assert.deepEqual(hits({ [MAIL]: recordOf, [SLACK]: other }), [`${MAIL}:1`, `${SLACK}:2`]);
});

test('an arrow at the top of a file counts, on one line or on several', () => {
  const short = `const cents = (value: number | null) => (value === null ? null : Math.round(value * 100));`;
  const long = `const cents = (value: number | null) =>\n  value === null ? null : Math.round(value * 1_000);`;
  const says = `const closes = (value: Stream) => {
  return typeof value.close === 'function' ? value.close : null;
};`;
  for (const arrow of [short, long, says]) {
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

test('a copy of what a package the other one lists exports is one, with no way through shared', () => {
  const ddd = 'packages/backend/ddd/src/json.ts';
  const packages = {
    'packages/backend/ddd/package.json': '{ "name": "@oppenheimer/backend-ddd" }',
    'apps/api/package.json': '{ "dependencies": { "@oppenheimer/backend-ddd": "workspace:*" } }',
  };
  assert.deepEqual(hits({ ...packages, [ddd]: `export ${recordOf}`, [MAIL]: recordOf }), [
    `${MAIL}:1`,
  ]);
});

test('files with no place in common, a spec and a file for another platform are left alone', () => {
  const sdk = 'packages/agents-sdk/src/json.ts';
  const spec = 'apps/api/src/slack/__tests__/slack.gateway.spec.ts';
  assert.deepEqual(hits({ [MAIL]: recordOf, [sdk]: recordOf, [spec]: recordOf }), []);
  const picker = 'apps/web/src/lib/picker';
  assert.deepEqual(hits({ [`${picker}.ts`]: recordOf, [`${picker}.ios.ts`]: recordOf }), []);
});
