import assert from 'node:assert/strict';
import { test } from 'node:test';
import { linesIn } from '../support/harness.mjs';
import practice from './message-in-schema.mjs';

const SCHEMA = 'packages/shared/src/schemas/task.schema.ts';

const hits = (schema, path = SCHEMA) =>
  linesIn(practice, path, `export const taskSchema = ${schema};`).length;

/** Checks that bring their message, and the same ones without it. */
function refuses(written) {
  for (const [wrong, right] of written) {
    assert.equal(hits(wrong), 1, wrong);
    assert.equal(hits(right), 0, right);
  }
}

test('a check that takes nothing else is handed its message alone', () => {
  const alone = `string number boolean date datetime time email url uuid emoji base64 jwt ipv4 ipv6
    cidrv4 cidrv6 int positive negative nonnegative nonpositive nonempty`;
  refuses(alone.split(/\s+/).map((name) => [`z.${name}('Not a value')`, `z.${name}()`]));
  refuses([["z.string().email('Invalid email address')", 'z.string().email()']]);
});

test('one that takes a value is handed it after the value, and the value is no message', () => {
  const measures = 'min max length gt gte lt lte multipleOf';
  refuses(
    measures.split(' ').map((name) => [`z.string().${name}(8, 'No')`, `z.string().${name}(8)`]),
  );
  refuses([
    ["z.string().regex(/^gh/, 'A GitHub token')", 'z.string().regex(/^gh/)'],
    ["z.string().startsWith('gh', 'A token')", "z.string().startsWith('gh')"],
    ["z.string().endsWith('.md', 'A note')", "z.string().endsWith('.md')"],
    ["z.string().includes('/', 'A path')", "z.string().includes('/')"],
    ["z.enum(['a', 'b'], 'Pick one')", "z.enum(['a', 'b'])"],
    ["z.literal('a', 'Only a')", "z.literal('a')"],
    ["z.array(row, 'A list')", 'z.array(row)'],
    ["z.object({ name }, 'A record')", 'z.object({ name })'],
    ["z.union([a, b], 'One of them')", 'z.union([a, b])'],
    ["z.discriminatedUnion('type', [a], 'One')", "z.discriminatedUnion('type', [a])"],
    ["z.custom(isFile, 'A file')", 'z.custom(isFile)'],
  ]);
});

test('a refine names its message by a key, never by a text', () => {
  const named = "z.string().refine(isZone, { params: { i18nKey: 'validation.invalid' } })";
  refuses([
    ["z.string().refine(isZone, 'Not a time zone')", 'z.string().refine(isZone)'],
    ["z.string().refine(isZone, { message: 'Not a time zone' })", named],
    ["z.string().refine(isZone, { path: ['zone'], error: 'Not a time zone' })", named],
    ["z.string().refine(isZone, { message: 'validation.invalid' })", named],
  ]);
});

test('the options of a check hold it under other names, and as a function', () => {
  assert.equal(hits('z.string().refine(isZone, { ...options, message })'), 0);
  refuses([
    ["z.string({ required_error: 'Required' })", 'z.string({ coerce: true })'],
    ["z.string({ invalid_type_error: 'A text' })", 'z.string({})'],
    ["z.number().min(1, { error: () => 'Too few' })", 'z.number().min(1, { abort: true })'],
  ]);
});

test('an issue raised by hand has one too', () => {
  const raising = (issue) => `z.object({ from, to }).superRefine((days, ctx) => { ${issue} })`;
  refuses([
    [
      raising("ctx.addIssue({ code: 'custom', path: ['to'], message: 'to is before from' });"),
      raising("ctx.addIssue({ code: 'custom', path: ['to'], params: { i18nKey } });"),
    ],
    [raising('ctx.addIssue(`at most $' + '{MAX} days`);'), raising('ctx.addIssue({ code });')],
    [
      raising("ctx.issues.push({ code: 'custom', message: 'to is before from' });"),
      raising("days.push('monday');"),
    ],
  ]);
});

test('a message kept in a constant is typed all the same', () => {
  const kept = (constant) => `${constant}
export const zone = z.string().refine(isZone, { message: NOT_A_ZONE });`;
  assert.deepEqual(linesIn(practice, SCHEMA, kept("const NOT_A_ZONE = 'Not a zone';")), [2]);
  assert.deepEqual(linesIn(practice, SCHEMA, kept('export const NOT_A_ZONE = `Not a zone`;')), [2]);
  assert.deepEqual(linesIn(practice, SCHEMA, kept('const NOT_A_ZONE = wordsFor(zone);')), []);
});

test('a text that is no message of a check is left alone', () => {
  assert.equal(hits("z.object({ message: z.string().default('Run it') })"), 0);
  assert.equal(hits("z.string().describe('What the bot is asked')"), 0);
  assert.equal(hits("{ type: 'answer', message: 'Run the weekly report' }"), 0);
  assert.equal(hits("name.trim().replace(/x/g, 'y').padStart(2, '0')"), 0);
  assert.equal(hits("date('2026-12-01')"), 0);
});

test('every schema of the shared package is read, and none of a settings file or a spec', () => {
  const flags = 'packages/shared/src/feature-flags/schema.ts';
  assert.equal(hits("z.string().min(1, 'A name')", flags), 1);
  assert.equal(hits("z.string().min(1, 'A name')", 'apps/api/src/config/health.config.ts'), 0);
  assert.equal(hits("z.string().min(1, 'A name')", SCHEMA.replace('.ts', '.spec.ts')), 0);
});
