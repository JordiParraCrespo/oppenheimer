import { run } from './run.mjs';

/** What an agent needs to change code in a checkout, less a commit. It is no sandbox. */
export const CODING_TOOLS = [
  'Read',
  'Edit',
  'Write',
  'Glob',
  'Grep',
  'Bash(pnpm:*)',
  'Bash(npx:*)',
  'Bash(git status:*)',
  'Bash(git diff:*)',
  'Bash(ls:*)',
  'Bash(cat:*)',
  'Bash(grep:*)',
  'Bash(sed -n:*)',
];

/** The identity of the session that runs the eval. An agent that kept it would write into that session. */
const OUR_SESSION = Object.fromEntries(
  [
    'CLAUDECODE',
    'CLAUDE_CODE_SESSION_ID',
    'CLAUDE_CODE_REMOTE_SESSION_ID',
    'CLAUDE_CODE_CHILD_SESSION',
    'CLAUDE_PID',
  ].map((name) => [name, undefined]),
);

/** The answer of `claude --output-format json`: its last line, as a hook may print before it. */
function answerIn(stdout) {
  const line = stdout.trimEnd().split('\n').at(-1);
  try {
    return JSON.parse(line);
  } catch {
    return null;
  }
}

/**
 * Has Claude Code work in the checkout at `dir`, and says what it cost. One that ran out of time is
 * graded as far as it came. One that never worked throws: what it left says nothing of the model.
 */
export function askAgent(dir, prompt, { model, tools, timeoutMinutes }) {
  const started = performance.now();
  const args = ['-p', prompt, '--output-format', 'json', '--model', model];
  const { ok, stdout, tail } = run(
    'claude',
    [...args, '--permission-mode', 'acceptEdits', '--allowedTools', tools.join(',')],
    dir,
    { timeoutMs: timeoutMinutes * 60_000, env: OUR_SESSION },
  );
  const seconds = Math.round((performance.now() - started) / 1000);
  const answer = answerIn(stdout);
  if (!answer && seconds >= timeoutMinutes * 60) return { ok, seconds, output: tail };
  if (!answer || (answer.is_error && !answer.total_cost_usd))
    throw new Error(`no agent worked: ${answer?.result ?? tail}`);
  return {
    ok,
    seconds,
    costUsd: answer.total_cost_usd,
    turns: answer.num_turns,
    result: answer.result,
  };
}
