import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { dirname, join } from 'node:path';
import timers from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

/**
 * The processes that run the specs, several side by side. A lane that is let go,
 * by this process ending in whatever way or by a break that never ends, gives back
 * what its specs took and ends itself with its workers (`lane.mjs`).
 */

const LANE = join(dirname(fileURLToPath(import.meta.url)), 'lane.mjs');
const START_TIMEOUT_MS = 60_000;
const STDERR_KEPT = 4000;

/** A lane whose process starts now, and again with the first question after `letGo`. */
export function openLane(setup) {
  let running = start(setup);
  // Whoever asks first is told that it did not start.
  running.catch(() => {});
  let ended = Promise.resolve();
  let isFresh = true;

  /** Resolves when what the specs took is given back. */
  function letGo() {
    ended = Promise.all([ended, running?.then(end, () => {})]);
    running = undefined;
    isFresh = true;
    return ended;
  }

  return {
    letGo,
    /** Whether the process has run nothing yet, so that its specs find what they need free. */
    get isFresh() {
      return isFresh;
    },
    /** Resolves to the lane's answer, or to `{ timedOut }` once its process is let go. */
    async ask(request, timeoutMs) {
      running ??= start(setup);
      isFresh = false;
      const current = await running;
      current.child.send(request);
      const answer = await nextFrom(current, timeoutMs);
      if (answer.timedOut) await letGo();
      return answer;
    },
  };
}

async function start(setup) {
  const child = spawn(process.execPath, [LANE, JSON.stringify(setup)], {
    cwd: setup.packageDir,
    // Its own process group, so a break that loops for ever dies with its workers.
    detached: true,
    stdio: ['ignore', 'ignore', 'pipe', 'ipc'],
    env: { ...process.env, VITE_CONFIG_NATIVE_IGNORE_WARNING: 'true' },
  });
  let said = '';
  const hear = (text) => {
    said = (said + text).slice(-STDERR_KEPT);
  };
  child.stderr.on('data', hear);
  const stopped = new Promise((resolve) => {
    child.on('exit', resolve);
    child.on('error', (error) => resolve(hear(error.message)));
  });
  const fail = (what) => new Error(`Vitest ${what}\n${said}`);
  const lane = { child, stopped, fail };
  const { timedOut } = await nextFrom(lane, START_TIMEOUT_MS);
  if (timedOut) {
    // Nothing has run in it yet, so there is nothing to give back.
    process.kill(-child.pid, 'SIGKILL');
    throw fail('did not start');
  }
  return lane;
}

async function nextFrom({ child, stopped, fail }, timeoutMs) {
  const waiting = new AbortController();
  const { signal } = waiting;
  try {
    const answer = await Promise.race([
      once(child, 'message', { signal }).then(([message]) => message),
      stopped.then(() => Promise.reject(fail('stopped'))),
      timers.setTimeout(timeoutMs, { timedOut: true }, { signal }),
    ]);
    if (answer.crash) throw Object.assign(new Error(answer.crash.message), answer.crash);
    return answer;
  } finally {
    waiting.abort();
  }
}

async function end({ child, stopped }) {
  if (child.connected) child.disconnect();
  await stopped;
}
