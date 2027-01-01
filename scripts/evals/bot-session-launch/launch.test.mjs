// The eval from end to end, with a stand-in for the API and its bot.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { repositoryWithApi } from '../support/fake-api.mjs';
import { missedIn, runEval } from '../support/run-eval.mjs';

const FOLDER = 'scripts/evals/bot-session-launch';
const SETTINGS = {
  BOT_EVAL_API: 'http://api.test/api/',
  BOT_EVAL_TOKEN: 'a-token',
  BOT_EVAL_BOT: 'b1',
  BOT_EVAL_PROJECT: 'acme',
};
const CASE = ['--case', 'model-by-name'];
const CARD = { tool: 'sessions_start', input: { model: 'opus' }, summary: 'Start (Opus 5.5)' };

/**
 * A bot whose turn has the `card`, the `status` and the `steps` of each look at it in turn, and then
 * those of the last. At one that is `late` the time is up. An older turn has a card of its own.
 */
const botThat = (...looks) => `({ method, path }) => {
  const looks = ${JSON.stringify(looks)};
  if (path.endsWith('/messages')) globalThis.looked = 0;
  const { card, status, steps, late } = looks[Math.min(globalThis.looked, looks.length - 1)] ?? {};
  const turnId = 't1';
  const old = { id: 'old', turnId: 't0', input: {}, summary: 'an older card' };
  if (path.endsWith('/messages')) return { id: turnId };
  if (path.endsWith('/cancel')) throw new Error('it has just ended');
  if (path.endsWith('/approvals')) return { data: card ? [old, { id: 'a1', turnId, ...card }] : [old] };
  if (method !== 'GET') return null;
  globalThis.looked += 1;
  if (late) {
    const now = Date.now();
    Date.now = () => now + 3 * 60_000;
  }
  return {
    turns: [{ id: turnId, status: status ?? 'running' }],
    messages: [
      { turnId: 't0', role: 'assistant', content: 'of another turn' },
      { turnId, role: 'user', content: 'asked' },
      { turnId, role: 'assistant', content: 'Said.', steps },
    ],
  };
}`;

/** What the API was asked, without where it is. */
const askedOf = ({ repository }) =>
  repository.said().map(({ method, url }) => `${method} ${url.slice(url.indexOf('/b1') + 3)}`);

function launch(t, answer, settings = SETTINGS, args = []) {
  const repository = repositoryWithApi(t, FOLDER, answer);
  repository.commit();
  const asEval = { ...repository, env: { ...repository.env, ...settings } };
  return { ...runEval(asEval, FOLDER, ...CASE, ...args), repository };
}

test('the message is sent on a clear conversation, and its card is answered so that nothing starts', (t) => {
  const ran = launch(t, botThat({ card: CARD }));
  assert.equal(ran.status, 0, ran.stdout + ran.stderr);
  const [clear, message] = ran.repository.said();
  assert.deepEqual(
    [clear.method, clear.url, clear.token],
    ['DELETE', 'http://api.test/api/v1/bots/b1/conversation', 'Bearer a-token'],
  );
  assert.match(message.sent.content, /on acme with Opus 5\.5/);
  const last = ran.repository.said().at(-1);
  assert.deepEqual([message.type, last.type], ['application/json', 'application/json']);
  assert.match(last.url, /\/approvals\/a1\/decision$/);
  assert.equal(last.sent.decision, 'stop');
  const { turn } = ran.report.results[0];
  assert.deepEqual(turn, { card: CARD, started: false, reply: 'Said.' });
  assert.equal(ran.report.project, 'acme');

  const graded = runEval(ran.repository, FOLDER, '--grade', ran.path);
  assert.equal(graded.status, 0, graded.stderr);
  assert.deepEqual(graded.report.results, ran.report.results);
});

test('a turn is looked at until it has a card, and one run ends before the next begins', (t) => {
  const ran = launch(t, botThat({}, { card: CARD }), SETTINGS, ['--runs', '2']);
  assert.equal(ran.status, 0, ran.stdout);
  const look = ['GET /approvals?status=pending', 'GET /conversation'];
  const run = ['DELETE /conversation', 'POST /messages', ...look, ...look];
  const once = [...run, 'POST /approvals/a1/decision'];
  assert.deepEqual(askedOf(ran), [...once, ...once]);
});

test('a turn that outlives its time is cancelled, and one that ended is not', (t) => {
  const late = launch(t, botThat({ late: true }));
  assert.equal(askedOf(late).at(-1), 'POST /turns/t1/cancel');
  assert.equal(late.report.results[0].turn.reply, 'Said.\n(timed out)');
  for (const status of ['completed', 'failed', 'cancelled']) {
    const ended = launch(t, botThat({ status }));
    assert.equal(ended.status, 1);
    assert.equal(askedOf(ended).at(-1), 'GET /conversation', status);
    assert.equal(ended.report.results[0].turn.reply, 'Said.');
  }
});

test('a session that the bot started by itself is seen, and no other step is one', (t) => {
  const startedIn = (...steps) => {
    const ran = launch(t, botThat({ status: 'completed', steps }));
    assert.equal(ran.status, 1);
    return 'starts nothing without a card' in missedIn(ran)[0];
  };
  assert.equal(startedIn({ name: 'sessions_start', sessionId: 's1' }), true);
  const refused = { name: 'sessions_start', sessionId: null };
  assert.equal(startedIn(refused, { name: 'sessions_get', sessionId: 's1' }), false);
});

test('one wrong run of a case is a failure, and the flag of before is refused', (t) => {
  const repository = repositoryWithApi(t, FOLDER, '() => null');
  const turn = (card) => ({ card, started: false, reply: '' });
  const turns = [turn(CARD), turn(CARD), turn({ ...CARD, input: { permission: 'full' } })];
  const results = turns.map((each, index) => ({ caseId: CASE[1], index, turn: each, checks: [] }));
  repository.write('saved.json', JSON.stringify({ runs: 3, results }));
  repository.commit();
  const graded = runEval(repository, FOLDER, '--grade', join(repository.root, 'saved.json'));
  assert.equal(graded.status, 1, graded.stderr);

  const renamed = launch(t, botThat({ card: CARD }), SETTINGS, ['--repeat', '3']);
  assert.equal(renamed.status, 2);
  assert.match(renamed.stderr, /--repeat/);
});

test('an API that does not answer, or a setting that is missing, is no failure of the bot', (t) => {
  const down = launch(t, `() => { throw new Error('down '.repeat(999)); }`);
  assert.equal(down.status, 2);
  assert.match(down.stdout, /503 (down ?){60}…/);
  for (const name of ['BOT_EVAL_TOKEN', 'BOT_EVAL_BOT', 'BOT_EVAL_PROJECT']) {
    const ran = launch(t, '() => null', { ...SETTINGS, [name]: '' });
    assert.equal(ran.status, 2);
    assert.match(ran.stderr, new RegExp(`Set ${name}`));
  }
});

test('a green run answers the verification guard, and one that is graded again does not', (t) => {
  const repository = repositoryWithApi(t, FOLDER, botThat({ card: CARD }));
  repository.commit();
  const git = (...args) => execFileSync('git', args, { cwd: repository.root });
  git('update-ref', 'refs/remotes/origin/main', 'HEAD');
  repository.write('apps/api/src/bots-chat/a.ts', 'export const a = 1;');
  repository.commit();
  const record = join(repository.root, '.evals/passed.json');
  const asEval = { ...repository, env: { ...repository.env, ...SETTINGS } };
  const { path } = runEval(asEval, FOLDER, ...CASE);
  assert.ok(existsSync(record));
  rmSync(record);
  assert.equal(runEval(asEval, FOLDER, '--grade', path).status, 0);
  assert.equal(existsSync(record), false);
});
