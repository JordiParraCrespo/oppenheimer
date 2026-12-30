import { isDomain, isForIntegration, isIntegration } from './suites.mjs';

/** What the runs say about each changed file, for the report to put into words. */

/** @param results what `proveIn` returned for each suite, with the suite it ran */
export function verdictsOf(files, results, { integration }) {
  const reached = files.filter(({ specs }) => specs.length > 0);
  const breaks = files.flatMap((file) => file.breaks.map((broken) => histories(broken, results)));
  const survivors = breaks.filter(({ by, isNoticed }) => by.length > 0 && !isNoticed);
  const entered = (of) => new Set(of.flatMap((result) => [...result.entered]));
  const byAny = entered(results);
  const byUnit = entered(results.filter(({ suite }) => !suite.isIntegration));

  const missing = (ids) =>
    reached
      .flatMap(({ blocks }) => outermost(blocks.filter(({ id }) => !ids.has(id))))
      .filter((block) => !isSaidBy(survivors, block))
      .map((block) => ({
        ...block,
        notTried: specsNotRun(block.of, results),
        unheard: unheardFor(block.of, results),
      }));
  const isLeftToIntegration = ({ notTried }) => !integration && notTried.some(isIntegration);
  const isRule = (block) =>
    isDomain(block) &&
    block.unheard.every(isIntegration) &&
    (isLeftToIntegration(block) || block.unheard.length > 0 || byAny.has(block.id));
  const rules = missing(byUnit).filter(isRule);
  const isSaidByRule = (one) =>
    rules.some((rule) => rule.id === one.id || (rule.of === one.of && isInside(one, rule)));
  const { unheard, integrationOnly, never } = Object.groupBy(
    missing(byAny).filter((block) => !isSaidByRule(block)),
    (block) => {
      if (block.unheard.length > 0) return 'unheard';
      return isLeftToIntegration(block) ? 'integrationOnly' : 'never';
    },
  );
  const open = breaks.filter((broken) => broken.isOpen && !isSaidByRule(broken));

  return {
    unreached: files.filter(({ specs }) => specs.length === 0),
    unrun: never ?? [],
    onlyIntegration: [...Map.groupBy(rules, ({ of }) => of)],
    survivors,
    overFakes: breaks.filter((broken) => isOverFakes(broken, integration)),
    untried: integration ? [] : reached.flatMap((file) => untriedIn(file, integrationOnly ?? [])),
    open: reached.flatMap((file) => openIn(file, unheard ?? [], open)),
    leftOut: breaks.filter(
      (broken) =>
        broken.runBy.some((spec) => mayJudge(spec, broken)) &&
        broken.by.length === 0 &&
        !broken.isOpen,
    ).length,
    failing: results.flatMap(({ failing }) => [...failing]),
    stopped: results.filter(({ trouble }) => trouble),
    tried: breaks.filter(({ by }) => by.length > 0).length,
  };
}

/** A break with the specs that run its line, those it was tried with, and those it was not. */
function histories(broken, results) {
  const runBy = results.flatMap(({ ran }) => ran.get(broken) ?? []);
  const by = results.flatMap(({ noticed, ran }) => (noticed.has(broken) ? ran.get(broken) : []));
  return {
    ...broken,
    runBy,
    by,
    notTried: [...specsNotRun(broken.of, results), ...runBy.filter((spec) => !by.includes(spec))],
    isNoticed: results.some(({ noticed }) => noticed.get(broken)),
    isOpen: by.length === 0 && isLeftOpen(broken, runBy, results),
  };
}

/** Whether a break was never tried since its run ended early, or since no sound spec runs its line. */
function isLeftOpen(broken, runBy, results) {
  const judges = (specs) => specs.some((spec) => mayJudge(spec, broken));
  return (
    results.some(({ abandoned }) => abandoned.includes(broken)) ||
    (!judges(runBy) && judges(unheardFor(broken.of, results)))
  );
}

const mayJudge = (spec, broken) => isIntegration(spec) || !isForIntegration(broken);

/** Whether unit specs run what only a database can judge, and no integration spec does or will. */
const isOverFakes = ({ runBy, isOpen, ...broken }, integration) =>
  runBy.length > 0 &&
  !isOpen &&
  !runBy.some((spec) => mayJudge(spec, broken)) &&
  (integration || !broken.of.specs.some(isIntegration));

/** The specs that import a file and did not judge it: an integration spec, one too far away, one that fails. */
function specsNotRun({ file, specs }, results) {
  const ran = new Set(
    results.flatMap(({ suite, sound }) =>
      suite.specsOf.get(file)?.filter((spec) => sound.has(spec)),
    ),
  );
  return specs.filter((spec) => !ran.has(spec));
}

/** The specs that were to judge a file and could not: they fail by themselves, or nothing ran at all. */
const unheardFor = ({ file }, results) =>
  results.flatMap(({ suite, sound }) =>
    (suite.specsOf.get(file) ?? []).filter((spec) => !sound.has(spec)),
  );

/** A break on the way into a block that nobody noticed says the same thing as the block. */
const isSaidBy = (survivors, block) =>
  survivors.some(
    (broken) => broken.of === block.of && (broken.line === block.line || isInside(block, broken)),
  );

/** What only an integration spec can judge in a file, when none was run. */
function untriedIn(file, blocks) {
  const specs = file.specs.filter(isIntegration);
  return specs.length > 0 ? placeIn(file, blocks, file.breaks.filter(isForIntegration), specs) : [];
}

/** What nobody judged in a file, with the specs that might have. */
function openIn(file, blocks, breaks) {
  const specs = [...blocks, ...breaks].flatMap(({ of, notTried }) => (of === file ? notTried : []));
  return placeIn(file, blocks, breaks, [...new Set(specs)]);
}

/** The `blocks` of a file, and how many of its `breaks` are outside them. */
function placeIn(file, blocks, breaks, specs) {
  const own = blocks.filter(({ of }) => of === file);
  const others = breaks.filter(
    (broken) => broken.of === file && !own.some((block) => isInside(broken, block)),
  ).length;
  return own.length + others > 0 ? [{ path: file.path, blocks: own, others, specs }] : [];
}

const outermost = (blocks) =>
  blocks.filter((block) => !blocks.some((outer) => isInside(block, outer)));

const isInside = (block, outer) =>
  block !== outer && block.start >= outer.start && block.end <= outer.end;
