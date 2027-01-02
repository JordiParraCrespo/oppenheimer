import { runBeside } from './run.mjs';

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

/** What `claude --output-format stream-json` says, a line for each event; a hook may print between them. */
function eventsIn(stdout) {
  return stdout.split('\n').flatMap((line) => {
    try {
      const event = JSON.parse(line);
      return event?.type ? [event] : [];
    } catch {
      return [];
    }
  });
}

/** Each use of a tool, in order: its name and what it was given. */
function toolsUsed(events) {
  return events
    .filter(({ type }) => type === 'assistant')
    .flatMap(({ message }) => message?.content ?? [])
    .filter(({ type }) => type === 'tool_use')
    .map(({ name, input }) => ({ name, input }));
}

/** Whether the agent gave `tool` a `field` like `pattern`. */
export const hasUsed = ({ used }, tool, field, pattern) =>
  used.some(({ name, input }) => name === tool && pattern.test(input?.[field] ?? ''));

/**
 * Has Claude Code work in the checkout at `dir`, and says what it cost and which tools it
 * used. One that ran out of time is graded as far as it came. One that never worked throws: what it
 * left says nothing of the model.
 */
export async function askAgent(dir, prompt, { model, tools, timeoutMinutes, env }) {
  const started = performance.now();
  const args = ['-p', prompt, '--output-format', 'stream-json', '--verbose', '--model', model];
  const mayEdit = tools.includes('Edit') ? ['--permission-mode', 'acceptEdits'] : [];
  const { ok, stdout, tail } = await runBeside(
    'claude',
    [...args, ...mayEdit, '--allowedTools', tools.join(',')],
    dir,
    { timeoutMs: timeoutMinutes * 60_000, env: { ...OUR_SESSION, ...env } },
  );
  const seconds = Math.round((performance.now() - started) / 1000);
  const events = eventsIn(stdout);
  const answer = events.findLast((event) => event.type === 'result');
  const used = toolsUsed(events);
  if (!answer && seconds >= timeoutMinutes * 60) return { ok, seconds, used, output: tail };
  if (!answer || (answer.is_error && !answer.total_cost_usd))
    throw new Error(`no agent worked: ${answer?.result ?? tail}`);
  return {
    ok,
    seconds,
    costUsd: answer.total_cost_usd,
    turns: answer.num_turns,
    result: answer.result,
    used,
  };
}
