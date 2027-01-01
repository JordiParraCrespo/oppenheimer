import assert from 'node:assert/strict';
import { test } from 'node:test';
import { findHits } from '../../checks/repo/practices.mjs';
import { hitsIn, memoryTree } from '../support/harness.mjs';
import practice from './stranded-comment.mjs';

const CATALOG = 'packages/shared/src/automations/catalog.ts';
const SPEC = 'apps/api/src/automations/__tests__/automations.integration.spec.ts';

/** The lines hit in a file that read `before` when the branch began. */
const after = (before, now, path = CATALOG) =>
  hitsIn(practice, { [path]: now }, { [path]: before }).map((hit) => Number(hit.split(':').at(-1)));

const HISTORY = '/** How far back the chart looks. */\nexport const HISTORY_DAYS = 30;\n';

test('new code between a doc comment and what it describes is a hit, with a comment of its own or not', () => {
  const [doc, constant] = HISTORY.split('\n');
  assert.deepEqual(after(HISTORY, `${doc}\nexport const NOTE_MAX = 500;\n${constant}\n`), [2]);
  const documented = `${doc}\n/** The longest note. */\nexport const NOTE_MAX = 500;\n\n${constant}\n`;
  assert.deepEqual(after(HISTORY, documented), [3]);
});

test('a hit says what the comment was written for', () => {
  const field = 'class Run {\n  /** Empty while it runs. */\n  endedAt?: Date;\n}\n';
  const gained = field.replace('  endedAt', '  startedAt: Date;\n  endedAt');
  const [hit] = findHits([practice], memoryTree({ [CATALOG]: gained }, { [CATALOG]: field }));
  assert.equal(hit.what, 'the comment above was written for `endedAt?: Date;`');
});

test('a plain comment counts once a blank line parts it from what it was for: a test, a Go function', () => {
  const list = "// The API answers one page.\ndescribe('the list', () => {});\n";
  const added = list.replace('describe', "describe('failures', () => {});\n\ndescribe");
  assert.deepEqual(after(`const DAY = 1;\n${list}`, `const DAY = 1;\n${added}`, SPEC), [3]);
  const go = '// Dial opens the link.\nfunc Dial() {}\n';
  const inserted = '// Dial opens the link.\nfunc Close() {}\n\nfunc Dial() {}\n';
  assert.deepEqual(after(go, inserted, 'apps/runner/internal/link/link.go'), [2]);
});

test('what a comment describes may change under it, gain a decorator, or be wrapped', () => {
  assert.deepEqual(after(HISTORY, HISTORY.replace('30', '60')), []);
  const read = '/** One page. */\n@Get()\nread() {}\n';
  assert.deepEqual(after(read, read.replace('@Get()', '@Throttle(READS)\n@Get()')), []);
  const load = '// The first read may fail.\nconst page = await load();\n';
  const caught = '// The first read may fail.\ntry {\n\n  const page = await load();\n} catch {}\n';
  assert.deepEqual(after(load, caught), []);
});

test('a comment over a few lines, over a whole spec or over a list of exports stays right', () => {
  const lines = '// What the owner may do.\nedit,\nremove,\n';
  assert.deepEqual(after(lines, lines.replace('edit,', 'add,\nedit,')), []);
  const spec = '/** What breaks this: a page read twice. */\nconst DAY = 1;\n';
  const helped = spec.replace('const DAY', 'const HOUR = 2;\n\nconst DAY');
  assert.deepEqual(after(spec, helped, SPEC), []);
  const barrel = "/** The API's client. */\nexport { read } from './read';\n";
  assert.deepEqual(
    after(barrel, barrel.replace('export', "export { add } from './add';\nexport")),
    [],
  );
});

test('a line that is said twice is not taken for the one that moved', () => {
  const read = '/** One page. */\n@Get()\nread() {}\n\n@Get()\nlist() {}\n';
  assert.deepEqual(after(read, `${read}\nmore() {}\n`), []);
  const none = '// Nothing to send.\nreturn null;\n\nreturn null;\n';
  assert.deepEqual(after(none, none.replace('null', '[]')), []);
});

test('a file this branch adds, or leaves alone, is not compared', () => {
  assert.deepEqual(hitsIn(practice, { [CATALOG]: HISTORY }), []);
  assert.deepEqual(after(HISTORY, HISTORY), []);
});
