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

/** A bot whose turn has this card, or this message. An older turn has a card of its own. */
const botThat = ({ card = null, message = {} }) => `({ method, path }) => {
  const turnId = 't1';
  const old = { id: 'old', turnId: 't0', input: {}, summary: 'an older card' };
  const card = ${JSON.stringify(card)};
  if (path.endsWith('/messages')) return { id: turnId };
  if (path.endsWith('/approvals')) return { data: card ? [old, { id: 'a1', turnId, ...card }] : [old] };
  if (method === 'GET')
    return {
      turns: [{ id: turnId, status: card ? 'running' : 'completed' }],
      messages: [
        { turnId: 't0', role: 'assistant', content: 'of another turn' },
        { turnId, role: 'user', content: 'asked' },
        { turnId, role: 'assistant', content: 'Said.', ...${JSON.stringify(message)} },
      ],
    };
}`;

function launch(t, answer, settings = SETTINGS) {
  const repository = repositoryWithApi(t, FOLDER, answer);
  repository.commit();
  const asEval = { ...repository, env: { ...repository.env, ...settings } };
  return { ...runEval(asEval, FOLDER, ...CASE), repository };
}

test('the message is sent on a clear conversation, and its card is answered so that nothing starts', (t) => {
  const card = { tool: 'sessions_start', input: { model: 'opus' }, summary: 'Start (Opus 5.5)' };
  const ran = launch(t, botThat({ card }));
  assert.equal(ran.status, 0, ran.stdout + ran.stderr);
  const [clear, message] = ran.repository.said();
  assert.deepEqual(
    [clear.method, clear.url, clear.token],
    ['DELETE', 'http://api.test/api/v1/bots/b1/conversation', 'Bearer a-token'],
  );
  assert.match(message.sent.content, /on acme with Opus 5\.5/);
  const last = ran.repository.said().at(-1);
  assert.match(last.url, /\/approvals\/a1\/decision$/);
  assert.equal(last.sent.decision, 'stop');
  const { turn } = ran.report.results[0];
  assert.deepEqual(turn, { card, started: false, reply: 'Said.' });
  assert.equal(ran.report.project, 'acme');

  const graded = runEval(ran.repository, FOLDER, '--grade', ran.path);
  assert.equal(graded.status, 0, graded.stderr);
  assert.deepEqual(graded.report.results, ran.report.results);
});

test('a session that the bot started by itself is seen', (t) => {
  const steps = [{ name: 'sessions_start', sessionId: 's1' }];
  const ran = launch(t, botThat({ message: { steps } }));
  assert.equal(ran.status, 1);
  assert.ok(missedIn(ran)[0]['starts nothing without a card']);
});

test('an API that does not answer, or a setting that is missing, is no failure of the bot', (t) => {
  const down = launch(t, `() => { throw new Error('down'); }`);
  assert.equal(down.status, 2);
  assert.match(down.stdout, /503 down/);
  for (const name of ['BOT_EVAL_TOKEN', 'BOT_EVAL_BOT', 'BOT_EVAL_PROJECT']) {
    const ran = launch(t, '() => null', { ...SETTINGS, [name]: '' });
    assert.equal(ran.status, 2);
    assert.match(ran.stderr, new RegExp(`Set ${name}`));
  }
});

test('a green run answers the verification guard, and one that is graded again does not', (t) => {
  const card = { input: {}, summary: 'Start (Opus 5.5)' };
  const repository = repositoryWithApi(t, FOLDER, botThat({ card }));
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
