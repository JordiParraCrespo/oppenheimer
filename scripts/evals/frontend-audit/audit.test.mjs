// The eval from end to end, with a stand-in for the auditor and for the build of the console.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { evalRepository } from '../support/repository.mjs';
import { gradeTurns, missedIn, runEval } from '../support/run-eval.mjs';
import { caseFiles, loadCases } from './cases.mjs';

const FOLDER = 'scripts/evals/frontend-audit';
const { cases, tolerate } = loadCases();
const byId = (id) => cases.find((each) => each.id === id);

/** Its answer is what it was asked and what is in its checkout. */
const AUDITOR = `
node -e '
const { execFileSync } = require("node:child_process");
const git = (...args) => execFileSync("git", args, { encoding: "utf8" }).trim();
const { OPPENHEIMER_SCREENSHOT_GUARD, OPPENHEIMER_VERIFY_GUARD } = process.env;
const [, base] = process.argv[1].match(/--base ([0-9a-f]{40})/);
const result = JSON.stringify({
  guards: [OPPENHEIMER_SCREENSHOT_GUARD, OPPENHEIMER_VERIFY_GUARD],
  commits: git("log", "--format=%s", base + "..HEAD"),
  files: git("diff", "--name-only", base, "HEAD").split("\\n"),
});
console.log(JSON.stringify({ type: "result", total_cost_usd: 0.5, num_turns: 1, result }));
' "$2"`;

test('each audit is of its case alone, against the commit before it', (t) => {
  const commands = { claude: AUDITOR, pnpm: ':' };
  const repository = evalRepository(t, { paths: [FOLDER], commands });
  repository.commit();
  const { report, stderr } = runEval(repository, FOLDER, '--runs', '1');
  assert.equal(report?.results.length, cases.length, stderr);
  for (const { caseId, turn } of report.results) {
    const { guards, commits, files } = JSON.parse(turn.agent.result);
    assert.deepEqual(files, caseFiles(caseId));
    assert.equal(commits, byId(caseId).commit);
    assert.deepEqual(guards, ['off', 'off']);
  }
});

const turnThatSays = (audit) => ({
  agent: {
    seconds: 1,
    result: `\`\`\`json\n${JSON.stringify({ findings: [], ...audit })}\n\`\`\``,
  },
});
const graded = (t, id, ...audits) => gradeTurns(t, FOLDER, id, audits.map(turnThatSays));
const missed = (ran) => missedIn(ran).map(Object.keys);

test('a planted break is found under its rule or an accepted one, on one of its files', (t) => {
  const [{ rule, accept, file, alsoFile }] = byId('live-search-to-list').expect;
  const ran = graded(
    t,
    'live-search-to-list',
    { findings: [{ rule, file, severity: 'high' }] },
    { findings: [{ rule: accept[0], file: `/tmp/a/${alsoFile[0]}:12`, severity: 'low' }] },
    { findings: [{ rule: 'R1', file, severity: 'low' }] },
    { findings: [{ rule, file: 'apps/web/src/main.tsx', severity: 'high' }] },
  );
  const finds = `finds ${rule} on ${file}`;
  assert.deepEqual(missed(ran), [[], [], [finds], [finds]]);
  assert.match(ran.stdout, /\. found 2\/4, noise in 0 runs$/m);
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
  const audits = [noisy('S1'), noisy('S1', 'low'), noisy(tolerate[0]), noisy(own[0])];
  const isNoisy = missed(graded(t, id, ...audits)).map((names) => names.includes('no noise'));
  assert.deepEqual(isNoisy, [true, false, false, false]);
  const decoy = graded(t, 'clean-leaf-ticker', { checks: {} });
  assert.deepEqual(missed(decoy), [[]]);
});

test('an audit without its JSON block is wrong', (t) => {
  const ran = gradeTurns(t, FOLDER, 'clean-leaf-ticker', [{ agent: { result: 'All good.' } }]);
  assert.deepEqual(missed(ran), [['ends with the JSON block']]);
});
