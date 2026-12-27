/**
 * The map of what holds each rule (`rules-held.mjs`): what counts as a heading,
 * what each way of being wrong says, and that the repository's own map is right
 * today. Without the last one a rule could be written with nothing to hold it.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { headingsIn, holderOf, mapOf, problemsIn, repository } from './rules-held.mjs';

const RULES = `# Rules
## Checked
## Asked
### Older
## Written
## Map
`;

const FILES = {
  'rules.md': RULES,
  'package.json': '{ "scripts": { "check:old": "node old.mjs", "check:left": "node left.mjs" } }',
  'scripts/ci/plan.mjs': "add('lint', 'Old', 'pnpm', ['check:old']);",
  '.linter.cjs': "{ name: 'no-loops-here' }",
};

const HELD = {
  Older: { check: ['package.json#check:old', '.linter.cjs'], 'in part': 'the other half' },
  Written: { text: 'nobody can see it from outside' },
  Map: { background: true },
};

/** Two rules that are held by reading, three that have a line, all as they should be. */
const world = ({ lines = {}, ...changed } = {}) => ({
  documents: ['rules.md'],
  practices: [{ id: 'no-x', rule: 'rules.md#Checked' }],
  questions: [{ id: 'is-y', rule: 'rules.md#Asked' }],
  held: { 'rules.md': { ...HELD, ...lines } },
  read: (path) => FILES[path] ?? null,
  ...changed,
});

/** The one problem of a world, which is what the author of a change reads. */
function problemOf(changed) {
  const problems = problemsIn(world(changed));
  assert.equal(problems.length, 1, problems.join('\n'));
  return problems[0];
}

test('a heading is one outside a code block, or a row of the decisions table', () => {
  const text = '# Title\n```bash\n# a comment\n```\n### Deep one\n| D1 | Keep it | … |\n| ID | … |';
  assert.deepEqual(headingsIn(text), [
    { title: 'Title', depth: 1 },
    { title: 'Deep one', depth: 3 },
    { title: 'D1', depth: 2 },
  ]);
});

test('each heading under the title is counted by what holds it, with what is left', () => {
  assert.deepEqual(problemsIn(world()), []);
  const headings = mapOf(world());
  assert.deepEqual(
    headings.map((heading) => [heading.title, holderOf(heading), heading.left]),
    [
      ['Checked', 'check', undefined],
      ['Asked', 'review', undefined],
      ['Older', 'check', 'the other half'],
      ['Written', 'text', undefined],
      ['Map', 'background', undefined],
    ],
  );
  const [checked] = mapOf(world({ lines: { Checked: { review: ['is-y'] } } }));
  assert.equal(holderOf(checked), 'both');
});

test('a heading that nothing holds fails, also when its line only says what is left', () => {
  const text = `${RULES}## New\n`;
  const read = (path) => (path === 'rules.md' ? text : (FILES[path] ?? null));
  assert.match(problemOf({ read }), /rules\.md#New is held by nothing.*README/);
  assert.match(problemOf({ read, lines: { New: { 'in part': 'all of it' } } }), /held by nothing/);
});

test('a practice, a question or a line that names a heading that is gone fails', () => {
  const gone = { id: 'gone', rule: 'rules.md#Renamed' };
  const { practices, questions } = world();
  assert.match(problemOf({ practices: [...practices, gone] }), /gone names rules\.md#Renamed/);
  assert.match(problemOf({ questions: [...questions, gone] }), /gone names rules\.md#Renamed/);
  assert.match(problemOf({ lines: { Renamed: { background: true } } }), /names rules\.md#Renamed/);
  const held = { ...world().held, 'other.md': { Checked: { background: true } } };
  assert.match(problemOf({ held }), /names other\.md#Checked/);
});

test('a check that is not there fails: its file, its name, or its step in the plan', () => {
  const checkedBy = (check) => problemOf({ lines: { Written: { check: [check] } } });
  assert.match(checkedBy('gone.spec.ts'), /gone\.spec\.ts holds .*no such check/);
  assert.match(checkedBy('.linter.cjs#no-loops'), /no such check/);
  assert.match(checkedBy('package.json#check:left'), /no such check/);
});

test('a line that names a question nobody asks fails', () => {
  assert.match(problemOf({ lines: { Written: { review: ['is-z'] } } }), /no question has that id/);
});

test('a line that repeats what names the heading by itself fails', () => {
  const files = { ...FILES, 'scripts/practices/no-x.mjs': 'export default {}' };
  const read = (path) => files[path] ?? null;
  const check = ['scripts/practices/no-x.mjs'];
  assert.match(problemOf({ read, lines: { Checked: { check } } }), /no-x\.mjs holds .*delete it/);
  assert.match(problemOf({ lines: { Asked: { review: ['is-y'] } } }), /is-y holds .*delete it/);
  assert.deepEqual(problemsIn(world({ read, lines: { Asked: { check } } })), []);
});

test('"text" and "background" go once something holds the heading', () => {
  assert.match(problemOf({ lines: { Checked: { text: 'nothing sees it' } } }), /held by no-x now/);
  assert.match(problemOf({ lines: { Asked: { background: true } } }), /held by is-y now/);
});

test('every heading of the rule documents is held by something that exists', async () => {
  assert.deepEqual(problemsIn(await repository()), []);
});
