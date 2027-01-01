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
  'scripts/checks/api/left-out.mjs': '',
  'scripts/checks/api/left-out/a-rule.mjs': '',
  'app/package.json': '{ "scripts": { "arch": "cruise src || true", "lint": "cruise src; true" } }',
};

const HELD = {
  Checked: { 'no hole known': true },
  Asked: { 'in part': 'the half that it does not ask' },
  Older: { check: ['package.json#check:old', '.linter.cjs'], 'in part': 'the other half' },
  Written: { text: 'nobody can see it from outside' },
  Map: { background: true },
};

/** Two rules that a practice and a question name, three that only have a line, all as they should be. */
const world = ({ lines = {}, ...changed } = {}) => ({
  documents: ['rules.md'],
  practices: [{ id: 'no-x', area: 'code', rule: 'rules.md#Checked' }],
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
      ['Asked', 'review', 'the half that it does not ask'],
      ['Older', 'check', 'the other half'],
      ['Written', 'text', undefined],
      ['Map', 'background', undefined],
    ],
  );
  const [checked] = mapOf(
    world({ lines: { Checked: { review: ['is-y'], 'no hole known': true } } }),
  );
  assert.equal(holderOf(checked), 'both');
});

test('a heading that nothing holds fails, also when its line only says what is left', () => {
  const text = `${RULES}## New\n`;
  const read = (path) => (path === 'rules.md' ? text : (FILES[path] ?? null));
  assert.match(problemOf({ read }), /rules\.md#New is held by nothing.*README/);
  assert.match(problemOf({ read, lines: { New: { 'in part': 'all of it' } } }), /held by nothing/);
  assert.match(problemOf({ read, lines: { New: { 'no hole known': true } } }), /held by nothing/);
});

// Regression: the runner's decisions on sessions, agents and the wire stood under the title of its
// ARCHITECTURE.md. The map has a line for each heading, so nobody saw that nothing held them.
test('a text under a title that is longer than an introduction fails', () => {
  const words = (count) => 'word '.repeat(count);
  const saying = (text) => ({
    read: (path) => (path === 'rules.md' ? text : (FILES[path] ?? null)),
  });
  const introducedBy = (text) => saying(RULES.replace('\n', `\n${text}\n`));
  const tooLong = /rules\.md has 301 words under its title.* Put them under headings/;
  assert.match(problemOf(introducedBy(words(301))), tooLong);
  assert.match(problemOf(saying(`${RULES}# Later\n${words(301)}`)), tooLong);
  const code = `\`\`\`\n${words(301)}\n\`\`\``;
  const table = `| ${words(301)} |`;
  const introduced = introducedBy(`${words(300)}\n${code}\n${table}`);
  assert.deepEqual(problemsIn(world(introduced)), []);
  const aboveAndBelow = saying(`---\n${words(301)}\n---\n${RULES}${words(301)}`);
  assert.deepEqual(problemsIn(world(aboveAndBelow)), []);
});

test('a heading that a check or a question holds says how much of it, once', () => {
  const { Checked, ...others } = world().held['rules.md'];
  const nobodySays =
    /#Checked is held by no-x, and nobody says how much of it.* or write "no hole known": true/;
  assert.match(problemOf({ held: { 'rules.md': others } }), nobodySays);
  const saying = (line) => problemOf({ lines: { Checked: line } });
  assert.match(saying({ 'in part': '' }), nobodySays);
  assert.match(saying({ 'in part': ' ' }), nobodySays);
  assert.match(saying({ 'no hole known': false }), nobodySays);
  const both = /#Checked says "no hole known" and "in part", and only one of the two can be so/;
  assert.match(saying({ ...Checked, 'in part': 'the other half' }), both);
  assert.match(saying({ ...Checked, 'in part': '' }), both);
  const { Older } = HELD;
  assert.match(
    problemOf({ lines: { Older: { check: Older.check } } }),
    /#Older is held by a check, and nobody says/,
  );
});

test('a heading that nothing better than its text holds says nothing of how much', () => {
  const { Written, Map: map } = HELD;
  const nothing = /says .*, and no check and no question holds it: delete that/;
  assert.match(problemOf({ lines: { Written: { ...Written, 'no hole known': true } } }), nothing);
  assert.match(problemOf({ lines: { Written: { ...Written, 'in part': 'half' } } }), nothing);
  assert.match(
    problemOf({ lines: { Map: { ...map, 'no hole known': true } } }),
    /#Map says "no hole known", and no/,
  );
});

test('a practice, a question or a line that names a heading that is gone fails', () => {
  const gone = { id: 'gone', rule: 'rules.md#Renamed' };
  const { practices, questions } = world();
  assert.match(problemOf({ practices: [...practices, gone] }), /gone names rules\.md#Renamed/);
  assert.match(problemOf({ questions: [...questions, gone] }), /gone names rules\.md#Renamed/);
  assert.match(problemOf({ lines: { Renamed: { background: true } } }), /names rules\.md#Renamed/);
  const held = { ...world().held, 'other.md': { Checked: { background: true } } };
  assert.match(problemOf({ held }), /names other\.md#Checked/);
  const documents = ['rules.md', 'other.md'];
  assert.match(problemOf({ held, documents }), /names other\.md#Checked/);
});

test('a check that is not there fails: its file, its name, or its step in the plan', () => {
  const checkedBy = (check) =>
    problemOf({ lines: { Written: { check: [check], 'no hole known': true } } });
  assert.match(checkedBy('gone.spec.ts'), /gone\.spec\.ts holds .*no such check/);
  assert.match(checkedBy('.linter.cjs#no-loops'), /no such check/);
  assert.match(checkedBy('package.json#check:left'), /no such check/);
});

// Regression: the module graph's script went out of `check:api-structure`, and `|| true` went into
// the script that reads the import rules, and every check stayed green.
test('a check that nothing starts, or whose failure is let through, holds nothing', () => {
  const checkedBy = (check) =>
    problemOf({ lines: { Written: { check: [check], 'no hole known': true } } });
  assert.match(
    checkedBy('scripts/checks/api/left-out.mjs'),
    /nothing starts scripts\/checks\/api\/left-out\.mjs/,
  );
  assert.match(
    checkedBy('scripts/checks/api/left-out/a-rule.mjs'),
    /nothing starts scripts\/checks\/api\/left-out\.mjs/,
  );
  assert.match(checkedBy('app/package.json#arch'), /passes when it fails/);
  assert.match(checkedBy('app/package.json#lint'), /passes when it fails/);
});

test('a line that names a question nobody asks fails', () => {
  const line = { review: ['is-z'], 'no hole known': true };
  assert.match(problemOf({ lines: { Written: line } }), /no question has that id/);
});

test('a line that repeats what names the heading by itself fails', () => {
  const files = { ...FILES, 'scripts/practices/code/no-x.mjs': 'export default {}' };
  const read = (path) => files[path] ?? null;
  const byPractice = { check: ['scripts/practices/code/no-x.mjs'], 'no hole known': true };
  const byQuestion = { review: ['is-y'], 'no hole known': true };
  assert.match(problemOf({ read, lines: { Checked: byPractice } }), /no-x\.mjs holds .*delete it/);
  assert.match(problemOf({ lines: { Asked: byQuestion } }), /is-y holds .*delete it/);
  assert.deepEqual(problemsIn(world({ read, lines: { Asked: byPractice } })), []);
});

test('"text" and "background" go once something holds the heading', () => {
  assert.match(problemOf({ lines: { Checked: { text: 'nothing sees it' } } }), /held by no-x now/);
  assert.match(problemOf({ lines: { Asked: { background: true } } }), /held by is-y now/);
});

test('every heading of the rule documents is held by something that exists', async () => {
  assert.deepEqual(problemsIn(await repository()), []);
});
