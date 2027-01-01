/** A run in which no agent worked says nothing of the model, and must not be graded as its failure. */
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { askAgent } from './agent.mjs';

/** Asks a stand-in for `claude` that runs `script`. */
function ask(t, script, timeoutMinutes = 1) {
  const bin = mkdtempSync(join(tmpdir(), 'agent-'));
  const { PATH } = process.env;
  t.after(() => {
    process.env.PATH = PATH;
    rmSync(bin, { recursive: true, force: true });
  });
  writeFileSync(join(bin, 'claude'), `#!/bin/sh\n${script}\n`, { mode: 0o755 });
  process.env.PATH = `${bin}:${PATH}`;
  return askAgent(bin, 'Do it.', { model: 'a-model', tools: ['Read'], timeoutMinutes });
}
const ANSWER = `echo '{"type":"result","total_cost_usd":0.5,"num_turns":3,"result":"'"$SAID"'"}'`;

test('its answer is the event of its result, whatever a hook printed around it', async (t) => {
  const { costUsd, turns, result } = await ask(
    t,
    `SAID=done; echo 'a hook: {}'; echo null; ${ANSWER}; echo '{"a":"hook"}'`,
  );
  assert.deepEqual({ costUsd, turns, result }, { costUsd: 0.5, turns: 3, result: 'done' });
});

test('nothing may still come on what it reads', async (t) => {
  assert.equal((await ask(t, `cat; SAID=done; ${ANSWER}`)).result, 'done');
});

test('it is not told which session runs the eval', async (t) => {
  const names = ['CLAUDECODE', 'CLAUDE_PID'].concat(
    ['', 'REMOTE_'].map((where) => `CLAUDE_CODE_${where}SESSION_ID`),
    'CLAUDE_CODE_CHILD_SESSION',
  );
  const before = Object.fromEntries(names.map((name) => [name, process.env[name]]));
  t.after(() => {
    for (const [name, value] of Object.entries(before))
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
  });
  for (const name of names) process.env[name] = 'ours';
  const all = names.map((name) => `$${name}`).join('');
  assert.equal((await ask(t, `SAID="[${all}]"; ${ANSWER}`)).result, '[]');
});

test('one that ended in an error after it worked is graded', async (t) => {
  const { ok, costUsd } = await ask(
    t,
    `echo '{"type":"result","is_error":true,"total_cost_usd":0.5}'; exit 1`,
  );
  assert.deepEqual({ ok, costUsd }, { ok: false, costUsd: 0.5 });
});

test('an agent that never worked is an error, with the reason', async (t) => {
  const refused = `echo '{"type":"result","is_error":true,"total_cost_usd":0,"result":"Invalid API key"}'; exit 1`;
  await assert.rejects(() => ask(t, refused), /no agent worked: Invalid API key/);
  await assert.rejects(() => ask(t, 'echo broken >&2; exit 1'), /no agent worked: broken/);
});

test('one that ran out of time is graded as far as it came', async (t) => {
  const { ok, output } = await ask(t, 'echo half; exec sleep 30', 1 / 60);
  assert.equal(ok, false);
  assert.match(output, /^half/);
});
