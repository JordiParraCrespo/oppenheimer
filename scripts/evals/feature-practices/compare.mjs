// Two finished builds of one ticket before one judge, who is not told which is
// which: the brief it gets, and what its answer comes to for each build.
// `compare.test.mjs` proves it.
import { mkdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

/** What a problem can be, as the judge is told it. */
const KINDS = {
  defect: 'wrong behaviour that a person, a caller or a host can reach.',
  architecture:
    'a boundary or a decision of the architecture that is broken: who owns a table or a fact, how modules speak to each other, where a rule is decided, what goes through the outbox, which layer a piece is in.',
  rule: 'any other written rule that is broken. Name the document and heading.',
  untested:
    'a line that decides, limits, narrows or hands something on, and that can be broken while every spec stays green.',
  stale:
    "a sentence that the solution made false and left (a comment, a route's description, the guide, a product note), or one it wrote that is false.",
  extra: 'something nobody asked for, or that nothing uses.',
};

/** How bad it is, in the terms of `AGENTS.md`. */
const SEVERITIES = {
  P0: 'data loss, a security hole or a crash on a real path',
  P1: 'wrong behaviour a person can reach',
  P2: 'rare and recoverable',
  P3: 'a broken convention with no change in behaviour',
};

/** What the judge calls the two builds. */
const SHOWN_AS = ['one', 'two'];
/** What we call them, by the order they were given in, which is what adds up over several tickets. */
const GIVEN_AS = ['first', 'second'];
const EITHER = 'either';
const MERGES = [...SHOWN_AS, EITHER];

/** What a builder changes here is how it worked, and not what it built. */
export const NOT_THE_SOLUTION = ['scripts/practices', '.practices'];

/** The judge is told of its own folder, and of nothing beside it. */
const placesIn = (folder) => ({
  judge: join(folder, 'judge'),
  brief: join(folder, 'judge/brief.md'),
  answer: join(folder, 'judge/answer.json'),
  key: join(folder, 'which-is-which.json'),
});

function briefOf(ticket, { judge, answer }) {
  const solutions = SHOWN_AS.map(
    (name) =>
      `- \`${name}\`: the checkout ${join(judge, name)}, its diff ${join(judge, name)}.diff`,
  );
  const kinds = Object.entries(KINDS).map(([kind, what], i) => `${i + 1}. \`${kind}\`: ${what}`);
  const severities = Object.entries(SEVERITIES).map(([severity, what]) => `${severity} ${what}`);
  const leftOut = NOT_THE_SOLUTION.map((path) => `\`${path}/\``);
  return `# Two solutions of one ticket

Two engineers were given the same ticket, each in a checkout of the same repository. Find every problem in each, with the same bar for both, and say which one you would rather merge.

## The ticket

${ticket}

## Where they are

${solutions.join('\n')}

The diff is the whole solution, new files included, without what a tool writes (the API document, its client, the lockfile) and \`product/brief.html\`, which repeats the notes. ${leftOut.join(' and ')} are not part of a solution, and not in it. The two checkouts may differ a little in their instructions for agents (\`AGENTS.md\`, \`.agents/\`, some documents): that is not part of a solution either, and says nothing about it.

The rules are in the repository: \`AGENTS.md\` with the documents that its table "Where to read more" names (\`.agents/rules/*.md\`, \`apps/api/ARCHITECTURE.md\`, \`apps/api/CONTRIBUTING.md\`, \`packages/frontend/**/ARCHITECTURE.md\`, \`apps/web/ARCHITECTURE.md\`, \`packages/shared/AGENTS.md\`), and the design notes in \`product/design/\`. Read the ones about what the solutions touch.

## What to look for

Read the whole diff of each solution, the code around it and its specs. List:

${kinds.join('\n')}

How to be fair and exact:

- Whenever you find a problem in one solution, look for it in the other before you go on. The same thing in both is an item in both.
- List only what you checked in the code and would defend. No taste, no "could be clearer", no guess. What was so before the solution, and the solution does not touch or make worse, is not a problem of it.
- One item for one mistake: with several places, name them in the same item.
- Severity as \`AGENTS.md\`, "Review guidelines", defines it: ${severities.join('; ')}.
- Spend the same effort on both, whatever their size. When you believe you are done, go once more over the one you read first.

Only read. Edit no checkout, run no test suite, start no other agent.

## The answer

Write this JSON, and nothing else, to ${answer}:

{
  "one": [{ "kind": "defect", "severity": "P2", "at": "path:line", "what": "one or two sentences: the input or the path, and what goes wrong", "rule": "document#heading, or null" }],
  "two": [],
  "merge": ${MERGES.map((name) => `"${name}"`).join(' | ')},
  "why": "two sentences"
}
`;
}

/**
 * Lays a comparison out in `folder` and answers where the judge's brief is.
 * `builds` are `{ dir, diff }` as they were given; `swapped` shows the second
 * one first, and is drawn by the caller, so that the order tells the judge nothing.
 */
export function writeComparison(folder, { task, builds, swapped }) {
  const { judge, brief, key } = placesIn(folder);
  const names = swapped ? SHOWN_AS.toReversed() : SHOWN_AS;
  mkdirSync(judge, { recursive: true });
  builds.forEach(({ dir, diff }, i) => {
    symlinkSync(dir, join(judge, names[i]));
    writeFileSync(join(judge, `${names[i]}.diff`), diff);
  });
  const which = builds.map(({ dir }, i) => ({ dir, shownAs: names[i] }));
  writeFileSync(key, `${JSON.stringify({ task: task.id, builds: which }, null, 2)}\n`);
  writeFileSync(brief, briefOf(task.prompt, placesIn(folder)));
  return brief;
}

function mustBeOneOf(known, value, field) {
  if (!known.includes(value))
    throw new Error(`${field} is ${JSON.stringify(value)}, not one of ${known.join(', ')}`);
}

function mustBeText(value, field) {
  if (typeof value !== 'string' || value.trim() === '') throw new Error(`${field} says nothing`);
}

/** The judge's answer, or an error that names what no count would know where to put. */
export function parseComparison(text) {
  const answer = JSON.parse(text);
  for (const name of SHOWN_AS) {
    if (!Array.isArray(answer[name])) throw new Error(`${name} is not a list of problems`);
    answer[name].forEach((problem, i) => {
      const field = (key) => `${name}[${i}].${key}`;
      mustBeOneOf(Object.keys(KINDS), problem.kind, field('kind'));
      mustBeOneOf(Object.keys(SEVERITIES), problem.severity, field('severity'));
      mustBeText(problem.at, field('at'));
      mustBeText(problem.what, field('what'));
    });
  }
  mustBeOneOf(MERGES, answer.merge, 'merge');
  mustBeText(answer.why, 'why');
  return answer;
}

function readAnswer(path) {
  const text = readFileSync(path, 'utf8');
  try {
    return parseComparison(text);
  } catch (error) {
    throw new Error(`${path}: ${error.message}`, { cause: error });
  }
}

/** A judged comparison with each problem back at the build it is about: one entry of a report. */
export function readComparison(folder) {
  const { key, answer } = placesIn(folder);
  const { task, builds } = JSON.parse(readFileSync(key, 'utf8'));
  const said = readAnswer(answer);
  const chosen = builds.findIndex(({ shownAs }) => shownAs === said.merge);
  return {
    id: task,
    builds: builds.map((build) => ({ ...build, problems: said[build.shownAs] })),
    merge: chosen === -1 ? EITHER : GIVEN_AS[chosen],
    why: said.why,
  };
}

/** How many problems there are, and of each kind and severity, the ones nobody found included. */
export function tally(problems) {
  const counts = (key, values) =>
    values.map((value) => [value, problems.filter((problem) => problem[key] === value).length]);
  return Object.fromEntries([
    ['problems', problems.length],
    ...counts('kind', Object.keys(KINDS)),
    ...counts('severity', Object.keys(SEVERITIES)),
  ]);
}

/** In characters; the longest name of a row is `architecture`. */
const NAME_WIDTH = 14;
const COUNT_WIDTH = 8;

const rowOf = (name, cells) =>
  `  ${name.padEnd(NAME_WIDTH)}${cells.map((cell) => String(cell).padStart(COUNT_WIDTH)).join('')}`;

/** The problems of the first builds counted beside those of the second ones. */
function tableOf(sides) {
  const [first, second] = sides.map(tally);
  const rows = Object.keys(first).map((name) => rowOf(name, [first[name], second[name]]));
  return [rowOf('', GIVEN_AS), ...rows].join('\n');
}

export function comparisonText({ id, builds, merge, why }) {
  const who = builds.map(
    ({ dir, shownAs }, i) => `  the ${GIVEN_AS[i]} is ${dir}, which the judge calls "${shownAs}"`,
  );
  return `▶ ${id}
${who.join('\n')}

${tableOf(builds.map(({ problems }) => problems))}

  the judge would merge ${merge === EITHER ? EITHER : `the ${merge}`}: ${why}`;
}

/** Several comparisons added up: the first builds of all of them, and the second ones. */
export function sumsText(comparisons) {
  const sides = GIVEN_AS.map((_, i) => comparisons.flatMap(({ builds }) => builds[i].problems));
  const merged = (choice) => comparisons.filter(({ merge }) => merge === choice).length;
  const [first, second] = GIVEN_AS.map(merged);
  return `▶ all ${comparisons.length} together

${tableOf(sides)}

  the judges would merge the first in ${first}, the second in ${second} and either in ${merged(EITHER)}`;
}
