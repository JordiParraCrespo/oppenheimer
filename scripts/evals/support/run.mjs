import { execFile, spawnSync } from 'node:child_process';

const LONGEST_COMMAND_MS = 15 * 60_000;
const LARGEST_OUTPUT_BYTES = 256 * 1024 * 1024;
/** What of a failed command's output a report keeps: the end says what went wrong. */
const TAIL_CHARACTERS = 1500;

const optionsFor = (cwd, { timeoutMs = LONGEST_COMMAND_MS, env = {} } = {}) => ({
  cwd,
  encoding: 'utf8',
  timeout: timeoutMs,
  maxBuffer: LARGEST_OUTPUT_BYTES,
  env: { ...process.env, FORCE_COLOR: '0', NO_COLOR: '1', ...env },
});

function resultOf(ok, stdout, ...rest) {
  const out = [stdout, ...rest].filter(Boolean).join('');
  return { ok, stdout: stdout ?? '', out, tail: out.slice(-TAIL_CHARACTERS) };
}

/** Runs a command to its end. It never throws: a grader reads a failure like any other answer. */
export function run(command, args, cwd, options) {
  const ran = spawnSync(command, args, optionsFor(cwd, options));
  return resultOf(ran.status === 0, ran.stdout, ran.stderr, ran.error?.message);
}

/** The same beside others. */
export function runBeside(command, args, cwd, options) {
  return new Promise((done) => {
    const child = execFile(command, args, optionsFor(cwd, options), (error, stdout, stderr) => {
      // Where the command ran, its message is the command and stderr again.
      const isStarted = typeof error?.code !== 'string';
      done(resultOf(!error, stdout, stderr, isStarted ? undefined : error.message));
    });
    // Claude Code waits for what may come on it.
    child.stdin?.end();
  });
}

/** On stderr, as it goes: the verdicts are on stdout, at the end. */
export const log = (message) => process.stderr.write(`${message}\n`);

/** Runs an eval. One that could not be run exits 2, so nothing takes it for a pass or a failure. */
export async function orUndecided(runEval) {
  try {
    await runEval();
  } catch (error) {
    console.error(error);
    process.exitCode = 2;
  }
}
