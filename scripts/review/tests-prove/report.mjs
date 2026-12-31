import { basename, dirname } from 'node:path';
import { counted } from '../../lib/text.mjs';
import { shortened } from '../../practices/support/text.mjs';

/** What a run found, as lines an agent can act on: one for each thing to prove. */
export function reportOf(verdicts) {
  const findings = findingsIn(verdicts);
  return {
    text: [findings.join('\n'), ...notesOn(verdicts, findings.length)].filter(Boolean).join('\n\n'),
    found: findings.length,
    isWhole: verdicts.stopped.length + verdicts.open.length + verdicts.untried.length === 0,
  };
}

const CONTROLLER = /\.http\.controller\.ts$/;
const isController = ({ path }) => CONTROLLER.test(path);

function findingsIn({ unreached, unrun, onlyIntegration, overFakes, survivors }) {
  const uncalled = [
    ...unreached.filter(isController).map(firstChange),
    ...unrun.filter(({ of }) => isController(of)),
  ];
  return [
    ...unreachedLines(unreached.filter((file) => !isController(file))),
    ...unrunLines(unrun.filter(({ of }) => !isController(of))),
    ...controllersLine(uncalled),
    ...onlyIntegration.map(ruleLine),
    ...[...Map.groupBy(overFakes, ({ of }) => of).values()].map(fakedLine),
    ...survivorLines(survivors),
  ];
}

function notesOn(verdicts, count) {
  const { files, survivors, untried, failing, stopped, open, leftOut, max, tried, seconds } =
    verdicts;
  const notes = [];
  if (count > 0) {
    notes.push(
      `${counted(count, 'finding')}. For each, add the case that fails when the line is wrong, or say in the pull request why it cannot matter.`,
    );
  }
  if (untried.length > 0) {
    notes.push(
      [
        'Not tried, since only an integration spec runs them. Add --integration to try them:',
        ...untried.map((place) => placeLine(place, ' in what a unit spec runs over a fake')),
      ].join('\n'),
    );
  }
  if (failing.length > 0) {
    notes.push(
      [
        'Left out, since they fail with nothing broken:',
        ...failing.map(([spec, message]) => `  ${basename(spec)}: ${causeIn(message)}`),
      ].join('\n'),
    );
  }
  notes.push(...stopped.map(stoppedNote));
  if (open.length > 0) {
    notes.push(['So nobody judged:', ...open.map((place) => placeLine(place))].join('\n'));
  }
  if (leftOut > 0) {
    notes.push(
      `${counted(leftOut, 'less telling break')} not tried: raise --max (now ${max}) to try them.`,
    );
  }
  notes.push(
    `${counted(files.length, 'file')}, ${counted(tried, 'break')} tried, ${tried - survivors.length} noticed, in ${Math.round(seconds)}s.`,
  );
  return notes;
}

function placeLine({ path, blocks, others, specs }, whereOthers = '') {
  const what = blocks.map(nameAndLine);
  if (others > 0) what.push(`${counted(others, 'break')}${whereOthers}`);
  return `  ${path}  ${what.join(', ')} (${named(specs)})`;
}

/** Why a suite did not come to its end. */
function stoppedNote({ suite, sound, trouble }) {
  const cause = causeIn(trouble.message);
  if (sound.size > 0) {
    const who = trouble.spec ? `${basename(trouble.spec)} now fails with nothing broken: ` : '';
    return `${suite.path} stopped halfway: ${who}${cause}`;
  }
  const needs = suite.isIntegration
    ? '\nIt needs Docker, or the servers that DB_HOST and REDIS_HOST name.'
    : '';
  return `${suite.path} could not run: ${cause}${needs}`;
}

const CAUSE_LINES = 5;

/** The first lines of an error, which name its cause before a diff or a stack. */
const causeIn = (message) => message.trim().split('\n').slice(0, CAUSE_LINES).join('\n    ');

/** What each one passes on is all a controller has to prove, so they are one finding. */
function controllersLine(blocks) {
  if (blocks.length === 0) return [];
  const calls = blocks.map(({ of, line }) => `${of.path}:${line}`);
  return [
    `${calls.join('\n')}  no spec runs ${blocks.length === 1 ? 'this controller' : 'these controllers'}, so a value forgotten on the way in or out goes unnoticed`,
  ];
}

const ruleLine = ([{ path }, blocks]) =>
  `${path}:${blocks[0].line}  no unit spec runs ${blocks.map(nameAndLine).join(', ')}: a rule in domain/ has a spec of its own`;

const fakedLine = (breaks) =>
  `${breaks[0].of.path}:${spanOf(breaks)}  only a fake answers it (${named(breaks[0].runBy)}): no integration spec that was run asks the database`;

const firstChange = (file) =>
  [...file.breaks, ...file.blocks].reduce((first, one) => (one.line < first.line ? one : first));

/** Files of one folder that no spec reaches, such as a query and its handler, lack one spec. */
function unreachedLines(files) {
  return [...Map.groupBy(files, ({ path }) => dirname(path)).values()].map((together) => {
    const places = together.map((file) => `${file.path}:${firstChange(file).line}`);
    const names = together.flatMap(declarationsOf);
    return `${places.join('\n')}  no spec reaches ${names.join(', ')}`;
  });
}

function declarationsOf({ breaks, blocks }) {
  const changed = [...breaks, ...blocks].toSorted((a, b) => a.line - b.line);
  return [...new Set(changed.map(({ declaration }) => declaration))];
}

/** One line for the functions of a file no spec enters, one for each branch. */
function unrunLines(unrun) {
  const bodies = Map.groupBy(
    unrun.filter(({ isBody }) => isBody),
    ({ of }) => of,
  );
  return [
    ...[...bodies].map(
      ([of, blocks]) =>
        `${of.path}:${blocks[0].line}  no spec runs ${blocks.map(nameAndLine).join(', ')}${untriedFor(blocks[0])}`,
    ),
    ...unrun
      .filter(({ isBody }) => !isBody)
      .map(
        ({ of, line, name, notTried }) =>
          `${of.path}:${line}  ${lineText(of, line)} → no spec runs this branch of ${name}${untriedFor({ notTried })}`,
      ),
  ];
}

const nameAndLine = ({ name, line, isBody }) =>
  `${isBody ? '' : 'a branch of '}${name} (line ${line})`;

/** The fields of one object are one thing to prove, and so are the breaks of one line. */
function survivorLines(survivors) {
  const together = Map.groupBy(
    survivors,
    ({ of, owner, line }) => `${of.path}:${owner ?? `line ${line}`}`,
  );
  return [...together.values()].map((found) => {
    // Nobody looks at what is returned, so nobody looks at its fields either.
    const nothing = found.filter(({ kind }) => kind === 'result');
    const group = nothing.length > 0 ? nothing : found;
    const [{ of, by, notTried, line }] = group;
    const who =
      notTried.length > 0 ? 'the specs that were tried still pass' : 'every spec still passes';
    const outcome = `${who} (${named(by)})${untriedFor({ notTried })}`;
    if (group.length > 1 && group.every(({ field }) => field)) {
      const fields = group.map((dropped) => `\`${dropped.field}\``).join(', ');
      return `${of.path}:${spanOf(group)}  dropped any one of ${fields}: ${outcome}`;
    }
    const changes = group.map(({ what }) => what).join(', or ');
    return `${of.path}:${line}  ${lineText(of, line)} → ${changes}: ${outcome}`;
  });
}

function spanOf(found) {
  const lines = found.map(({ line }) => line);
  const [first, last] = [Math.min(...lines), Math.max(...lines)];
  return first === last ? first : `${first}-${last}`;
}

const untriedFor = ({ notTried }) =>
  notTried.length > 0 ? ` [not tried: ${named(notTried)}]` : '';

const LONGEST_LINE = 100;

const lineText = ({ text }, line) => shortened(text.split('\n')[line - 1], LONGEST_LINE);

const named = (specs, shown = 2) => {
  const names = specs.slice(0, shown).map((spec) => basename(spec));
  return specs.length > shown
    ? `${names.join(', ')} and ${specs.length - shown} more`
    : names.join(', ');
};
