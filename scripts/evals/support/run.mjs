import { spawnSync } from 'node:child_process';

const LONGEST_COMMAND_MS = 15 * 60_000;
const LARGEST_OUTPUT_BYTES = 256 * 1024 * 1024;
/** What of a failed command's output a report keeps: the end says what went wrong. */
const TAIL_CHARACTERS = 1500;

/** Runs a command to its end. It never throws: a grader reads a failure like any other answer. */
export function run(command, args, cwd, { timeoutMs = LONGEST_COMMAND_MS, env = {} } = {}) {
  const { status, error, ...said } = spawnSync(command, args, {
    cwd,
    encoding: 'utf8',
    timeout: timeoutMs,
    maxBuffer: LARGEST_OUTPUT_BYTES,
    env: { ...process.env, FORCE_COLOR: '0', NO_COLOR: '1', ...env },
  });
  const stdout = said.stdout ?? '';
  const out = [stdout, said.stderr, error?.message].filter(Boolean).join('');
  return { ok: status === 0, stdout, out, tail: out.slice(-TAIL_CHARACTERS) };
}

/** On stderr, as it goes: the verdicts are on stdout, at the end. */
export const log = (message) => process.stderr.write(`${message}\n`);
