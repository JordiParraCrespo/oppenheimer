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
const ANSWER = `echo '{"total_cost_usd":0.5,"num_turns":3,"result":"'"$SAID"'"}'`;

test('its answer is the last line, whatever a hook printed before', (t) => {
  const { costUsd, turns, result } = ask(t, `SAID=done; echo 'a hook: {}'; ${ANSWER}`);
  assert.deepEqual({ costUsd, turns, result }, { costUsd: 0.5, turns: 3, result: 'done' });
});

test('it is not told which session runs the eval', (t) => {
  process.env.CLAUDE_CODE_SESSION_ID = 'ours';
  t.after(() => delete process.env.CLAUDE_CODE_SESSION_ID);
  assert.equal(ask(t, `SAID="[$CLAUDE_CODE_SESSION_ID]"; ${ANSWER}`).result, '[]');
});

test('an agent that never worked is an error, with the reason', (t) => {
  const refused = `echo '{"is_error":true,"total_cost_usd":0,"result":"Invalid API key"}'; exit 1`;
  assert.throws(() => ask(t, refused), /no agent worked: Invalid API key/);
  assert.throws(() => ask(t, 'echo broken >&2; exit 1'), /no agent worked: broken/);
});

test('one that ran out of time is graded as far as it came', (t) => {
  const { ok, output } = ask(t, 'echo half; exec sleep 30', 1 / 60);
  assert.equal(ok, false);
  assert.match(output, /^half/);
});
