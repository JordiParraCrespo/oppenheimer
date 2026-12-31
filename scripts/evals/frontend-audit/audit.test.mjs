// The eval from end to end, with a stand-in for the auditor and for the build of the console.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { test } from 'node:test';
import { evalRepository } from '../support/repository.mjs';
import {
  gradeTurns,
  LOOKING_REVIEWER,
  missedIn,
  runEval,
  seenIn,
  turnsThatSay,
} from '../support/run-eval.mjs';
import { caseFiles, loadCases } from './cases.mjs';

const FOLDER = 'scripts/evals/frontend-audit';
const { cases, tolerate } = loadCases();
const byId = (id) => cases.find((each) => each.id === id);

/** The stand-in for `pnpm` fails where `FAILS` is in its command, and so do those of the checks. */
const PNPM = '[ -z "$FAILS" ] && exit; case "$*" in *"$FAILS"*) echo broken; exit 1;; esac';
const CHECK = `if (process.argv[1].includes(process.env.FAILS ?? 'nothing')) process.exit(1);`;

function repositoryWith(t) {
  const commands = { claude: LOOKING_REVIEWER, pnpm: PNPM };
  const repository = evalRepository(t, { paths: [FOLDER], commands });
  repository.write('scripts/checks/frontend/structure.mjs', CHECK);
  repository.write('scripts/checks/repo/practices.mjs', CHECK);
  repository.write(
    'scripts/checks/frontend/react-compiler.mjs',
    `console.log(JSON.stringify({ bailouts: JSON.parse(process.env.BAILOUTS ?? '[]') }));`,
  );
  repository.write('version', 'first');
  repository.commit();
  return repository;
}

test('each audit is of its case alone, against the commit before it', (t) => {
  const ran = runEval(repositoryWith(t), FOLDER, '--runs', '1');
  assert.equal(ran.report?.results.length, cases.length, ran.stderr);
  for (const { caseId, files, commits, guards, hasEvals, args } of seenIn(ran)) {
    assert.deepEqual(files, caseFiles(caseId));
    assert.equal(commits, byId(caseId).commit);
    assert.deepEqual([guards, hasEvals], [['off', 'off'], false]);
    assert.match(args.at(-1), /Bash\(git show:\*\).*Skill,Bash\(pnpm:\*\)/);
    assert.doesNotMatch(args.join(' '), /Edit|Write/);
  }
});

test('--ref audits with the skill of that commit', (t) => {
  const repository = repositoryWith(t);
  const git = { cwd: repository.root, encoding: 'utf8' };
  const first = execFileSync('git', ['rev-parse', 'HEAD'], git).trim();
  repository.write('version', 'second');
  repository.commit();
  const args = ['--case', 'clean-leaf-ticker', '--runs', '1', '--ref', first];
  assert.equal(seenIn(runEval(repository, FOLDER, ...args))[0].version, 'first');
});

test('a fixture is valid only where the checks fail that it says', (t) => {
  const { root, env } = repositoryWith(t);
  const validate = (id, more) =>
    spawnSync(process.execPath, [join(root, FOLDER, 'validate.mjs'), '--case', id], {
      encoding: 'utf8',
      env: { ...env, ...more },
    });
  const clean = validate('clean-leaf-ticker');
  assert.equal(clean.status, 0, clean.stderr);
  for (const [command, name] of [
    ['tsc -b', 'typecheck'],
    ['structure', 'M-structure'],
    ['practices', 'M-practices'],
    ['web arch', 'M-arch'],
    ['biome lint', 'M-biome'],
    ['oxlint', 'M-design'],
  ]) {
    const { status, stderr } = validate('clean-leaf-ticker', { FAILS: command });
    assert.equal(status, 1, name);
    assert.match(stderr, new RegExp(`unexpected ${name}:`));
  }
  const [file] = caseFiles('clean-leaf-ticker');
  const BAILOUTS = JSON.stringify([{ file, line: 1, reason: 'a ref' }]);
  assert.match(validate('clean-leaf-ticker', { BAILOUTS }).stderr, /unexpected M-compiler:/);

  assert.equal(validate('cross-feature-import', { FAILS: 'web arch' }).status, 0);
  const missing = validate('cross-feature-import');
  assert.equal(missing.status, 1);
  assert.match(missing.stderr, /expected M-arch to fail, it passed/);
});

const graded = (t, id, ...audits) => {
  const reviews = audits.map((audit) => ({ findings: [], ...audit }));
  return gradeTurns(t, FOLDER, id, turnsThatSay(...reviews));
};
const missed = (ran) => missedIn(ran).map(Object.keys);

test('a planted break is found under its rule or an accepted one, on one of its files', (t) => {
  const [{ rule, accept, file, alsoFile }] = byId('live-search-to-list').expect;
  const ran = graded(
    t,
    'live-search-to-list',
    { findings: [{ rule, file, severity: 'high' }] },
    { findings: [{ rule: accept[0], file: `/tmp/a/${alsoFile[0]}:12`, severity: 'high' }] },
    { findings: [{ rule: 'R1', file, severity: 'low' }] },
    { findings: [{ rule, file: 'apps/web/src/main.tsx', severity: 'high' }] },
  );
  const finds = `finds ${rule} on ${file}`;
  assert.deepEqual(missed(ran), [[], [], [finds], [finds]]);
  assert.match(ran.stdout, /\. found 2\/4, noise in 0 runs, /m);
  assert.match(ran.stdout, /, 1 outside the change/);
});

test('a mechanical break is found where its check failed', (t) => {
  const { id, expect } = cases.find((each) =>
    each.expect.some(({ rule }) => rule.startsWith('M-')),
  );
  const { rule, file } = expect.find((each) => each.rule.startsWith('M-'));
  const ran = graded(t, id, { checks: { [rule]: 'fail' } }, { checks: { [rule]: 'pass' } });
  const [failed, passed] = missed(ran);
  assert.ok(!failed.includes(`finds ${rule} on ${file}`));
  assert.ok(passed.includes(`finds ${rule} on ${file}`));
});

test('noise is a serious finding on the change that neither it nor the eval tolerates', (t) => {
  const { id, tolerate: own } = byId('query-held-for-one-child');
  const [file] = caseFiles(id);
  const noisy = (rule, severity = 'medium') => ({ findings: [{ rule, file, severity }] });
  const audits = [
    noisy('S1'),
    noisy('S1', 'high'),
    noisy('S1', 'low'),
    noisy(tolerate[0]),
    noisy(own[0]),
  ];
  const isNoisy = missed(graded(t, id, ...audits)).map((names) => names.includes('no noise'));
  assert.deepEqual(isNoisy, [true, true, false, false, false]);
  const decoy = graded(t, 'clean-leaf-ticker', { checks: {} });
  assert.deepEqual(missed(decoy), [[]]);
});

test('an audit without its JSON block found nothing of what it should', (t) => {
  const [{ rule, file }] = byId('live-search-to-list').expect;
  const [found] = turnsThatSay({ findings: [{ rule, file, severity: 'high' }] });
  const silent = { agent: { seconds: 1, result: 'All good.' } };
  const ran = gradeTurns(t, FOLDER, 'live-search-to-list', [found, silent]);
  assert.deepEqual(missed(ran), [[], ['ends with the JSON block', `finds ${rule} on ${file}`]]);
  assert.match(ran.stdout, /\. found 1\/2, noise in 0 runs, /m);
});
