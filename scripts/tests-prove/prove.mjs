import { rankOf } from './breaks.mjs';
import { judgeAll, runAll, runSettled } from './judge.mjs';
import { openLane } from './lanes.mjs';
import { instrument } from './probes.mjs';

/**
 * Runs the specs of one package over the changed files: once with every probe in
 * place, to learn which spec runs which line, then once for each break with only
 * the specs that run it.
 *
 * @param suite `{ packageDir, config, specsOf: Map<file, spec[]> }`
 * @param files the changed files the suite's specs reach, with breaks and blocks
 * @param choose picks, out of the breaks a spec runs, those worth a run
 * @returns what `runWhole` learnt, as far as it came; `noticed`, the failure each break
 *   that was judged gave, or undefined; `abandoned`, the chosen ones that were not; and
 *   `trouble`, the error that ended the run early
 */
export async function proveIn(
  suite,
  files,
  { root, lanes: laneCount, fromSource, choose, onBreak },
) {
  const setup = {
    root,
    packageDir: suite.packageDir,
    config: suite.config,
    fromSource,
    changed: files.map(({ file }) => file),
  };
  const specs = [...new Set(files.flatMap(({ file }) => suite.specsOf.get(file)))];
  const lanes = Array.from({ length: Math.min(laneCount, specs.length) }, () => openLane(setup));
  const noticed = new Map();
  const onJudged = (broken, by) => {
    noticed.set(broken, by);
    onBreak(broken, by);
  };
  let whole = { ran: new Map(), entered: new Set(), sound: new Set(), failing: new Map() };
  let chosen = [];
  let trouble;
  try {
    whole = await runWhole(lanes, files, suite, specs);
    chosen = choose([...whole.ran].filter(([, by]) => by.length > 0).map(([broken]) => broken));
    await judgeAll(lanes, chosen, { ...whole, onJudged });
  } catch (error) {
    trouble = error;
  } finally {
    await Promise.all(lanes.map((lane) => lane.letGo()));
  }
  const abandoned = chosen.filter((broken) => !noticed.has(broken));
  return { ...whole, noticed, abandoned, trouble };
}

/**
 * @returns `ran`, the specs that run each break; `entered`, the probes a spec went
 *   through; `sound`, the specs that can judge a break, and `failing`, those that cannot
 *   since they fail with nothing broken, each with its message; and `wholeMs`
 */
async function runWhole(lanes, files, suite, specs) {
  const probed = files.map(({ file, text, breaks, blocks }) => [
    file,
    instrument(
      text,
      [...breaks, ...blocks].map(({ id, probe }) => ({ id, ...probe })),
    ),
  ]);
  const shares = await Promise.all(
    lanes.map((lane, index) =>
      runAll(
        lane,
        probed,
        specs.filter((_, at) => at % lanes.length === index),
      ),
    ),
  );
  const failed = shares.flatMap(({ failing }) => [...failing.keys()]);
  // One of them alone finds the room that they had taken together.
  if (failed.length > 0) await Promise.all(lanes.map((lane) => lane.letGo()));
  const { failing } = await runSettled(lanes[0], [], failed);
  const passing = failed.filter((spec) => !failing.has(spec));
  const again = await runSettled(lanes[0], probed, passing);
  // A probe can upset a spec that compares a schema or counts its checks. It can
  // still judge a break: only one that fails on the file as it is cannot.
  const upset = [...again.failing.keys()];
  const sound = new Set(specs.filter((spec) => !failing.has(spec)));
  const hits = byProbe(
    [...shares, again].flatMap((run) => run.hits),
    sound,
  );
  return {
    ran: spectatorsOf(files, suite, { hits, sound, upset }),
    entered: enteredIn(files, suite, { hits, upset }),
    sound,
    failing,
    wholeMs: Math.max(...shares.map(({ ms }) => ms)),
  };
}

function byProbe(records, sound) {
  const inTests = new Map();
  const outside = new Set();
  for (const record of records) {
    for (const id of record.outsideTests) outside.add(id);
    if (!sound.has(record.spec)) continue;
    for (const id of record.inTests) {
      if (!inTests.has(id)) inTests.set(id, new Set());
      inTests.get(id).add(record.spec);
    }
  }
  return { inTests, outside };
}

/** The probes a spec went through; a file an upset spec imports is given the benefit of the doubt. */
function enteredIn(files, suite, { hits, upset }) {
  const doubtful = files
    .filter(({ file }) => suite.specsOf.get(file).some((spec) => upset.includes(spec)))
    .flatMap(({ blocks }) => blocks.map(({ id }) => id));
  return new Set([...hits.inTests.keys(), ...hits.outside, ...doubtful]);
}

/** For each break, the specs that run its line, in the order the suite gives them. */
function spectatorsOf(files, suite, { hits, sound, upset }) {
  const ran = new Map();
  for (const { file, breaks } of files) {
    const reaching = suite.specsOf.get(file).filter((spec) => sound.has(spec));
    for (const broken of breaks) {
      const by = hits.outside.has(broken.id)
        ? reaching
        : reaching.filter((spec) => hits.inTests.get(broken.id)?.has(spec) || upset.includes(spec));
      ran.set(broken, by);
    }
  }
  return ran;
}

/**
 * The `count` most telling breaks, taken from each file in turn so that one long
 * file does not use up the run.
 */
export function mostTelling(breaks, count) {
  const byFile = [...Map.groupBy(breaks, ({ of }) => of).values()].map((ofFile) =>
    ofFile.toSorted((a, b) => rankOf(a) - rankOf(b)),
  );
  const chosen = [];
  for (let turn = 0; chosen.length < count && byFile.some((ofFile) => ofFile[turn]); turn += 1) {
    chosen.push(...byFile.flatMap((ofFile) => ofFile[turn] ?? []));
  }
  return chosen.slice(0, count);
}
