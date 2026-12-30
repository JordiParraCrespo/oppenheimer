import { rankOf } from './breaks.mjs';
import { isDomain, isForIntegration } from './suites.mjs';

/**
 * Which breaks a suite tries, after the suites before it. A break belongs to the first
 * suite whose specs run it and may judge it, and `--max` counts those that are tried. A
 * later suite looks again at what went by the first, and never at what the first had no
 * room for: the specs of another package run a line without looking at it, so that they
 * pass would be told as a finding.
 *
 * @param ran the breaks that the specs of `suite` run
 * @param results what `proveIn` returned for the suites before, each with its suite
 * @param waiting the breaks of every file that a suite after it reaches
 */
export function chosenFor(suite, ran, { results, waiting, max }) {
  const mayTry = ran.filter((broken) => mayJudge(suite, broken));
  const own = mayTry.filter((broken) => !isTaken(broken, results));
  const tried = new Set(results.flatMap(({ noticed }) => [...noticed.keys()]));
  const isTold = (broken) =>
    results.some(({ noticed }) => noticed.get(broken)) || (suite.isIntegration && isDomain(broken));
  const again = mayTry.filter((broken) => tried.has(broken) && !isTold(broken));
  const others = waiting.filter((broken) => !own.includes(broken) && !isTaken(broken, results));
  const share = own.length / (own.length + others.length || 1);
  return [...again, ...mostTelling(own, Math.ceil((max - tried.size) * share))];
}

const mayJudge = ({ isIntegration }, broken) => isIntegration || !isForIntegration(broken);

const isTaken = (broken, results) =>
  results.some(({ suite, ran }) => mayJudge(suite, broken) && ran.get(broken)?.length > 0);

/**
 * The `count` most telling breaks, taken from each file in turn so that one long
 * file does not use up the run.
 */
function mostTelling(breaks, count) {
  const { first = [], spare = [] } = Object.groupBy(breaks, ({ isSpare }) =>
    isSpare ? 'spare' : 'first',
  );
  return [...inTurns(first), ...inTurns(spare)].slice(0, count);
}

/** The most telling one of each file, then the second of each, and so on. */
function inTurns(breaks) {
  const byFile = [...Map.groupBy(breaks, ({ of }) => of).values()].map((ofFile) =>
    ofFile.toSorted((a, b) => rankOf(a) - rankOf(b)),
  );
  const longest = Math.max(0, ...byFile.map(({ length }) => length));
  return Array.from({ length: longest }, (_, turn) =>
    byFile.flatMap((ofFile) => ofFile[turn] ?? []),
  ).flat();
}
