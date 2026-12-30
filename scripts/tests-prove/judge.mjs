import { applyBreak } from './breaks.mjs';

/**
 * Who notices a break. A spec also fails when a server is gone or has no room
 * left, so a failure is a proof only while the same spec passes with nothing broken.
 */

const LONGEST_RUN_MINUTES = 10;
/** On top of what every spec took together: past it, a break has made something loop. */
const PATIENCE_MS = 20_000;

/** @returns `hits`, the first message of each spec that is `failing`, and the `ms` it took */
export async function runAll(lane, texts, specs) {
  if (specs.length === 0) return { hits: [], failing: new Map(), ms: 0 };
  const started = performance.now();
  const answer = await lane.ask({ texts, specs }, LONGEST_RUN_MINUTES * 60_000);
  if (answer.timedOut) {
    throw new Error(
      `its specs were not over after ${LONGEST_RUN_MINUTES} minutes. Name fewer files or lines.`,
    );
  }
  return {
    hits: answer.hits,
    failing: new Map(answer.failures.toReversed().map(({ spec, message }) => [spec, message])),
    ms: performance.now() - started,
  };
}

/** Runs what fails again in a fresh process, which finds room where the lane had taken it all. */
export async function runSettled(lane, texts, specs) {
  const { isFresh } = lane;
  const run = await runAll(lane, texts, specs);
  if (run.failing.size === 0 || (isFresh && run.failing.size === specs.length)) return run;
  await lane.letGo();
  const again = await runSettled(lane, texts, [...run.failing.keys()]);
  return { ...run, hits: [...run.hits, ...again.hits], failing: again.failing };
}

/**
 * Judges the breaks, several side by side but none of them beside another that needs
 * the same spec: on one server a spec hears its own messages from the other lane.
 *
 * @param ran the specs that run each break
 * @param wholeMs how long all the specs took
 */
export async function judgeAll(lanes, breaks, { ran, wholeMs, onJudged }) {
  const left = [...breaks];
  const running = new Set();
  const witnesses = new Set();
  const judgeNext = async (lane) => {
    for (;;) {
      const next = left.findIndex((broken) => ran.get(broken).every((spec) => !running.has(spec)));
      // Whoever runs the specs of those that are left takes them afterwards.
      if (next < 0) return;
      const [broken] = left.splice(next, 1);
      const specs = ran.get(broken);
      for (const spec of specs) running.add(spec);
      try {
        const by = await witnessOf(lane, broken, specs, wholeMs + PATIENCE_MS);
        if (by?.spec) witnesses.add(by.spec);
        onJudged(broken, by);
      } catch (error) {
        left.unshift(broken);
        throw error;
      } finally {
        for (const spec of specs) running.delete(spec);
      }
    }
  };
  const [first, ...others] = lanes;
  if (others.length > 0) {
    // One that finds no room beside the others leaves its break to them, or to the last one.
    await Promise.allSettled(lanes.map(judgeNext));
    await Promise.all(others.map((lane) => lane.letGo()));
  }
  await judgeNext(first);
  // With a server gone every test fails, whatever is broken.
  const { failing } = await runSettled(first, [], [...witnesses]);
  throwFirst(failing);
}

const OUT_OF_TIME = /timed out in \d+ms/;
const isSeenByTest = ({ test, message }) => test !== undefined && !OUT_OF_TIME.test(message);

/**
 * The first failure a break gives, or undefined when every spec still passes. One that
 * no test saw with its own eyes counts when it comes back, and only where the spec
 * passes right after it with nothing broken.
 */
async function witnessOf(lane, broken, specs, patienceMs) {
  const texts = [[broken.of.file, applyBreak(broken.of.text, broken)]];
  let limitMs = patienceMs;
  let hasFailed = false;
  for (;;) {
    const { isFresh } = lane;
    const by = await firstFailure(lane, texts, specs, limitMs);
    if (!by || isSeenByTest(by)) return by;
    const { failing, ms } = await runAll(lane, [], by.spec ? [by.spec] : specs);
    if (failing.size > 0) {
      if (isFresh) throwFirst(failing);
      await lane.letGo();
    } else {
      if (hasFailed || (by.isEndless && ms < limitMs / 2)) return by;
      hasFailed = true;
      limitMs += 2 * ms;
    }
  }
}

async function firstFailure(lane, texts, specs, limitMs) {
  const { timedOut, failures } = await lane.ask({ texts, specs, bail: true }, limitMs);
  return timedOut ? { message: 'never finished', isEndless: true } : failures[0];
}

/** Ends the run when a spec fails with nothing broken. */
function throwFirst(failing) {
  for (const [spec, message] of failing) throw Object.assign(new Error(message), { spec });
}
