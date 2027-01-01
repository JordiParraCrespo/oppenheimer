// Two builds before one judge: that nothing the judge is given says which is
// which, and that what it answers is counted for the build it is about.
//   node --test scripts/evals/feature-practices/compare.test.mjs
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  comparisonText,
  parseComparison,
  readComparison,
  sumsText,
  tally,
  writeComparison,
} from './compare.mjs';

const RUN = join(dirname(fileURLToPath(import.meta.url)), 'run.mjs');
const scratch = realpathSync(mkdtempSync(join(tmpdir(), 'compare-test-')));
after(() => rmSync(scratch, { recursive: true, force: true }));

const problem = (kind, severity) => ({ kind, severity, at: 'a.ts:1', what: 'It breaks.' });
const answerOf = (one, two, merge = 'either') => ({ one, two, merge, why: 'It breaks less.' });

/** A comparison of a build with the new rules and one without, laid out in a folder of its own. */
function laidOut(name, swapped) {
  const folder = join(scratch, name);
  const builds = ['with-rules', 'without-rules'].map((build) => {
    const dir = join(scratch, build);
    mkdirSync(dir, { recursive: true });
    return { dir, diff: `diff of the build ${build === 'with-rules' ? 'A' : 'B'}\n` };
  });
  const task = { id: 'a-ticket', prompt: 'Let people pause a host.' };
  const brief = writeComparison(folder, { task, builds, swapped });
  return { folder, brief, judge: dirname(brief), builds };
}

function judged(name, swapped, answer) {
  const { folder, judge } = laidOut(name, swapped);
  writeFileSync(join(judge, 'answer.json'), JSON.stringify(answer));
  return readComparison(folder);
}

for (const swapped of [false, true]) {
  const drawn = swapped ? 'the second build first' : 'the first build first';

  test(`the judge is told of two builds and not which is which, with ${drawn}`, () => {
    const { folder, brief, judge, builds } = laidOut(`told-${swapped}`, swapped);
    const text = readFileSync(brief, 'utf8');
    assert.match(text, /Let people pause a host\./);
    for (const path of ['one', 'two', 'one.diff', 'two.diff', 'answer.json'])
      assert.ok(text.includes(join(judge, path)), path);

    const beside = readdirSync(folder).filter((name) => join(folder, name) !== judge);
    assert.equal(beside.length, 1);
    for (const secret of [...beside, ...builds.map(({ dir }) => dir)])
      assert.ok(!text.includes(secret), secret);
  });

  test(`a problem is counted for the build whose files the judge read, with ${drawn}`, () => {
    const { judge, builds } = laidOut(`read-${swapped}`, swapped);
    const shownAs = (build) =>
      ['one', 'two'].find((name) => realpathSync(join(judge, name)) === build.dir);
    const names = builds.map(shownAs);
    assert.deepEqual(names.toSorted(), ['one', 'two']);
    builds.forEach(({ diff }, i) => {
      assert.equal(readFileSync(join(judge, `${names[i]}.diff`), 'utf8'), diff);
    });

    const [nameOfFirst] = names;
    const answer = { ...answerOf([], [], nameOfFirst), [nameOfFirst]: [problem('defect', 'P1')] };
    const { builds: found, merge } = judged(`counted-${swapped}`, swapped, answer);
    assert.deepEqual(
      found.map(({ dir, problems }) => [dir, problems.length]),
      [
        [builds[0].dir, 1],
        [builds[1].dir, 0],
      ],
    );
    assert.equal(merge, 'first');
  });
}

/** A checkout as `--prepare` leaves one, with the files its builder wrote. */
function builtIn(name, files) {
  const dir = join(scratch, name);
  const who = ['-c', 'user.name=eval', '-c', 'user.email=eval@localhost'];
  const git = (...args) =>
    execFileSync('git', [...who, '-c', 'commit.gpgsign=false', ...args], { cwd: dir });
  mkdirSync(dir);
  git('init', '-q');
  git('commit', '-q', '--allow-empty', '-m', 'chore: start of the ticket');
  for (const file of files) {
    mkdirSync(dirname(join(dir, file)), { recursive: true });
    writeFileSync(join(dir, file), 'new\n');
  }
  return dir;
}

const compareIn = (...dirs) =>
  spawnSync('node', [RUN, '--compare', ...dirs, '--task', 'guest-messages'], {
    env: { ...process.env, TMPDIR: scratch },
    encoding: 'utf8',
  });

test('a trace of how a build was made is in no diff that the judge reads', () => {
  const plain = builtIn('plain', ['apps/api/src/note.ts']);
  const supported = builtIn('supported', [
    ...['apps/api/src/note.ts', '.practices/review.md'],
    'scripts/practices/api/raw-time.ledger.json',
  ]);
  const [, brief] = /the judge's brief: (.+)/.exec(compareIn(plain, supported).stderr);
  const [one, two] = ['one.diff', 'two.diff'].map((name) =>
    readFileSync(join(dirname(brief), name), 'utf8'),
  );
  assert.match(one, /apps\/api\/src\/note\.ts/);
  assert.equal(one, two);
});

test('which of the two the judge reads first is drawn each time', () => {
  const builds = ['drawn', 'drawn-too'].map((name) => builtIn(name, ['a.ts']));
  const seen = new Set();
  // Thirty fair draws all fall alike once in half a billion runs.
  for (let draws = 0; draws < 30 && seen.size < 2; draws += 1) {
    const [, folder] = /--compared (.+)/.exec(compareIn(...builds).stderr);
    const which = JSON.parse(readFileSync(join(folder, 'which-is-which.json'), 'utf8'));
    seen.add(which.builds[0].shownAs);
  }
  assert.deepEqual([...seen].toSorted(), ['one', 'two']);
});

test('a checkout that nobody built in is refused', () => {
  const { status, stderr } = compareIn(builtIn('built', ['a.ts']), builtIn('untouched', []));
  assert.notEqual(status, 0);
  assert.match(stderr, /untouched holds no solution to compare/);
});

test('a judge that would merge either has chosen neither', () => {
  assert.equal(judged('either', true, answerOf([], [])).merge, 'either');
});

test('an answer that no count could place is refused, by the field and what it says', () => {
  const refused = (answer, message) =>
    assert.throws(() => parseComparison(JSON.stringify(answer)), message);
  const good = problem('defect', 'P1');
  refused(answerOf([good, problem('bug', 'P1')], []), /one\[1\]\.kind is "bug", not one of defect/);
  refused(answerOf([], [problem('stale', 'P4')]), /two\[0\]\.severity is "P4", not one of P0/);
  refused(answerOf([{ ...good, severity: undefined }], []), /one\[0\]\.severity is undefined/);
  refused(answerOf([{ ...good, at: '' }], []), /one\[0\]\.at says nothing/);
  refused(answerOf([{ ...good, what: undefined }], []), /one\[0\]\.what says nothing/);
  refused(answerOf([], undefined), /two is not a list/);
  refused(answerOf([], [], 'both'), /merge is "both", not one of one, two, either/);
  refused({ ...answerOf([], []), why: ' ' }, /why says nothing/);
});

test('an answer that is refused says in which file it is', () => {
  const { folder, judge } = laidOut('refused', false);
  writeFileSync(join(judge, 'answer.json'), 'All good.');
  assert.throws(() => readComparison(folder), new RegExp(`${join(judge, 'answer.json')}: `));
});

test('the answer the brief asks for is one that is read', () => {
  const text = readFileSync(laidOut('sample', false).brief, 'utf8');
  const sample = text.slice(text.lastIndexOf('\n{\n')).replace(/ \| "\w+"/g, '');
  assert.equal(parseComparison(sample).one.length, 1);
});

test('every kind and severity has its count, the ones nobody found too', () => {
  const problems = [problem('defect', 'P1'), problem('defect', 'P2'), problem('stale', 'P3')];
  assert.deepEqual(tally(problems), {
    ...{ problems: 3, defect: 2, architecture: 0, rule: 0, untested: 0, stale: 1, extra: 0 },
    ...{ P0: 0, P1: 1, P2: 1, P3: 1 },
  });
});

test('one comparison is printed with a count for each build and the one the judge would merge', () => {
  const found = judged('printed', true, answerOf([problem('stale', 'P3')], [], 'two'));
  const text = comparisonText(found);
  assert.match(text, /first is \S+\/with-rules, which the judge calls "two"/);
  assert.match(text, /stale +0 +1\n/);
  assert.match(text, /would merge the first: It breaks less\./);
});

test('several are added up by the order they were given in, whatever the judges called them', () => {
  const mine = [problem('defect', 'P1')];
  const sums = sumsText([
    judged('sum-1', false, answerOf(mine, [], 'two')),
    judged('sum-2', true, answerOf([], mine, 'one')),
    judged('sum-3', true, answerOf([], mine)),
  ]);
  assert.match(sums, /problems +3 +0\n/);
  assert.match(sums, /P1 +3 +0\n/);
  assert.match(sums, /the first in 0, the second in 2 and either in 1/);
});
