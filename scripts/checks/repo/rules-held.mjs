#!/usr/bin/env node
/**
 * What holds each rule that is written down: a check that fails, a question a
 * fresh reviewer answers about the change, or nothing better than its text.
 *
 * A practice (`practices/<area>/<id>.mjs`) and a question (`practices/questions/*.json`)
 * name one heading in `rule`, and are found there by reading them. The rest is in
 * `practices/held.json`, a line for a heading:
 *
 *   "check": ["<file>#<name in it>"]   what fails: a script the CI plan runs, a
 *                                      linter's rule, a spec, a hook, or a
 *                                      practice whose `rule` is another heading
 *   "review": ["<question's id>"]      a question whose `rule` is another heading
 *   "in part": "<what is left>"        a rule under it that nothing named sees
 *   "no hole known": true              somebody broke each rule under it, and each was seen
 *   "text": "<why nothing better>"     only written down
 *   "background": true                 no rule under it: a map, an example
 *
 * A heading that a check or a question holds says one of the two: with one check
 * under it, it looked held, and nobody asked what that check lets through.
 *
 * `--help` lists the commands.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { readCommandLine } from '../../../.agents/hooks/command-line.mjs';
import { isMain } from '../../../.agents/hooks/is-main.mjs';
import { ROOT } from '../../lib/checkout.mjs';
import { loadPractices } from './practices.mjs';

const HELD = 'scripts/practices/held.json';
const QUESTIONS = 'scripts/practices/questions';
const RULES = '.agents/rules';
const PLAN = 'scripts/ci/plan.mjs';

/**
 * The documents that are mostly rules. The other `AGENTS.md` files say what
 * their package is: a practice or a question may name a heading in one, and
 * nothing asks what holds the rest.
 */
const DOCUMENTS = [
  'AGENTS.md',
  ...readdirSync(join(ROOT, RULES)).map((name) => `${RULES}/${name}`),
  '.agents/skills/refactor/references/decisions.md',
  'apps/api/AGENTS.md',
  'apps/api/ARCHITECTURE.md',
  'apps/api/CONTRIBUTING.md',
  'apps/web/AGENTS.md',
  'apps/web/ARCHITECTURE.md',
  'apps/mobile/ARCHITECTURE.md',
  'apps/runner/AGENTS.md',
  'apps/runner/ARCHITECTURE.md',
  'packages/frontend/ARCHITECTURE.md',
  'packages/frontend/web/ARCHITECTURE.md',
  'packages/frontend/mobile/ARCHITECTURE.md',
  'packages/frontend/design-system/AGENTS.md',
  'packages/frontend/design-system/web/AGENTS.md',
  'packages/shared/AGENTS.md',
  'packages/translations/AGENTS.md',
];

/** The marks and the title of a heading. */
const HEADING = /^(#+) (.+?)\s*$/;

/** A row of the decisions table, `| D1 | …`, is read as the heading `D1`. */
const DECISION = /^\| (D\d+) \|/;

/** The lines of a document that are in no code block. */
function linesOutsideCode(text) {
  let isCode = false;
  return text.split('\n').filter((line) => {
    const isFence = /^\s*```/.test(line);
    if (isFence) isCode = !isCode;
    return !isFence && !isCode;
  });
}

/** The headings of a document with their depth, code blocks left out. */
export function headingsIn(text) {
  const headings = [];
  for (const line of linesOutsideCode(text)) {
    const [, marks, title] = line.match(HEADING) ?? [];
    if (title) headings.push({ title, depth: marks.length });
    const decision = line.match(DECISION);
    if (decision) headings.push({ title: decision[1], depth: 2 });
  }
  return headings;
}

/** How many words stand directly under a title, `#`; code blocks and tables are left out. */
function wordsUnderTitle(text) {
  let depth = 0;
  let words = 0;
  for (const line of linesOutsideCode(text)) {
    const [, marks] = line.match(HEADING) ?? [];
    if (marks) depth = marks.length;
    else if (depth === 1 && !line.startsWith('|')) words += line.match(/\S+/g)?.length ?? 0;
  }
  return words;
}

/** `file#Heading` in its two parts; a heading may have a `#` of its own. */
function splitRule(rule) {
  const at = rule.indexOf('#');
  return at < 0 ? [rule, ''] : [rule.slice(0, at), rule.slice(at + 1)];
}

const escaped = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Whether `<file>` is there, and `<file>#<name>` has that name in it, whole. A
 * script of the root `package.json` is one the CI plan runs: another holds nothing.
 */
function isThere(check, read) {
  const [path, name] = splitRule(check);
  const files = path === 'package.json' ? [path, PLAN] : [path];
  const whole = new RegExp(`(?<![\\w-])${escaped(name)}(?![\\w-])`);
  return files.map(read).every((text) => text !== null && (name === '' || whole.test(text)));
}

const REPOSITORY_CHECK = /^scripts\/checks\/[\w-]+\/[\w-]+\.mjs$/;

/** The check that starts it, for a rule in the folder beside one: `structure.mjs`, for `structure/clock.mjs`. */
const startedAs = (path) =>
  path.replace(/^(scripts\/checks\/[\w-]+\/[\w-]+)\/[\w-]+\.mjs$/, '$1.mjs');

/** What a command that failed is followed by where the next one hides it: `a || true`, `a; b`. */
const LETS_FAILURE_PASS = /\|\||;/;

/** Why a check that a line names holds nothing, with what to do about it; undefined for one that does. */
function flawOf(check, read) {
  if (!isThere(check, read)) {
    return 'there is no such check: name the one that does (`<file>` or `<file>#<name in it>`), or say what holds it now';
  }
  const [path, name] = splitRule(check);
  const isStarted = ['package.json', PLAN].some((file) => read(file)?.includes(startedAs(path)));
  if (REPOSITORY_CHECK.test(startedAs(path)) && !isStarted) {
    return `nothing starts ${startedAs(path)}: put it back into the script of \`package.json\` or the step of \`${PLAN}\` that did`;
  }
  const command = path.endsWith('package.json') ? JSON.parse(read(path)).scripts?.[name] : '';
  if (LETS_FAILURE_PASS.test(command))
    return 'that script passes when it fails: join its commands with `&&`';
  return undefined;
}

/**
 * Every heading at `##` or deeper of the documents, with what holds it. A rule
 * is written at either depth, and each heading answers for the lines directly
 * under it. A title has no line: `problemsOfTitle` keeps what stands under one to
 * the length of an introduction.
 */
export function mapOf({ documents, practices, questions, held, read }) {
  const naming = (list, rule) => list.filter((one) => one.rule === rule).map(({ id }) => id);
  return documents.flatMap((file) =>
    headingsIn(read(file) ?? '')
      .filter(({ depth }) => depth > 1)
      .map(({ title }) => {
        const line = held[file]?.[title] ?? {};
        return {
          file,
          title,
          practices: naming(practices, `${file}#${title}`),
          questions: [...naming(questions, `${file}#${title}`), ...(line.review ?? [])],
          checks: line.check ?? [],
          left: line['in part'],
          hasNoKnownHole: line['no hole known'] === true,
          text: line.text,
          isBackground: line.background === true,
        };
      }),
  );
}

/** Which column of the table a heading is counted in. */
export function holderOf({ practices, questions, checks, text, isBackground }) {
  const isChecked = practices.length + checks.length > 0;
  if (isChecked && questions.length > 0) return 'both';
  if (isChecked) return 'check';
  if (questions.length > 0) return 'review';
  if (text) return 'text';
  return isBackground ? 'background' : 'nothing';
}

function isHeading(rule, read) {
  const [file, title] = splitRule(rule);
  return headingsIn(read(file) ?? '').some((heading) => heading.title === title);
}

/** The practices and questions that name a heading that was renamed or removed. */
function lostRules({ practices, questions, read }) {
  return [...practices, ...questions]
    .filter(({ rule }) => !isHeading(rule, read))
    .map(
      ({ id, rule }) => `${id} names ${rule}, which is gone: name the heading that says it now.`,
    );
}

/** What the line of `held.json` for `rule` says that is not so. */
function problemsOfLine(rule, { check = [], review = [] }, world) {
  const { documents, practices, questions, read } = world;
  if (!documents.includes(splitRule(rule)[0]) || !isHeading(rule, read)) {
    return [
      `${HELD} names ${rule}, which is no heading of a rule document: write the heading as it is now, or delete the line.`,
    ];
  }
  const namingIt = [
    ...practices
      .filter((one) => one.rule === rule)
      .map(({ id, area }) => `scripts/practices/${area}/${id}.mjs`),
    ...questions.filter((one) => one.rule === rule).map(({ id }) => id),
  ];
  const unheld = check
    .map((one) => ({ one, flaw: flawOf(one, read) }))
    .filter(({ flaw }) => flaw)
    .map(({ one, flaw }) => `${HELD} says ${one} holds ${rule}, and ${flaw}.`);
  const unasked = review
    .filter((id) => !questions.some((question) => question.id === id))
    .map(
      (id) =>
        `${HELD} says the question ${id} holds ${rule}, and no question has that id: name the one that does, or say what holds it now.`,
    );
  const repeated = [...check, ...review]
    .filter((one) => namingIt.includes(one))
    .map(
      (one) =>
        `${HELD} says ${one} holds ${rule}, which is its own \`rule\` and is read there: delete it from the line.`,
    );
  return [...unheld, ...unasked, ...repeated];
}

/** That nothing holds a heading, that its line is out of date, or that it does not say, once, how much is held. */
function problemsOfHeading(heading) {
  const { practices, questions, text, isBackground, left, hasNoKnownHole } = heading;
  const rule = `${heading.file}#${heading.title}`;
  const holder = holderOf(heading);
  if (holder === 'nothing') {
    return [
      `${rule} is held by nothing. Write a practice or a question that names it, or a line in ${HELD}: scripts/practices/README.md says how to choose.`,
    ];
  }
  const amounts = [hasNoKnownHole && '"no hole known"', left !== undefined && '"in part"'].filter(
    Boolean,
  );
  if (['text', 'background'].includes(holder)) {
    if (amounts.length === 0) return [];
    return [
      `${rule} says ${amounts.join(' and ')}, and no check and no question holds it: delete that from its line in ${HELD}, or name what holds it.`,
    ];
  }
  const holders = [...practices, ...questions].join(', ') || 'a check';
  if (text || isBackground) {
    return [
      `${rule} is held by ${holders} now: delete "text" or "background" from its line in ${HELD}.`,
    ];
  }
  if (amounts.length === 2) {
    return [
      `${rule} says ${amounts.join(' and ')}, and only one of the two can be so: delete the other from its line in ${HELD}.`,
    ];
  }
  if (hasNoKnownHole || left?.trim()) return [];
  return [
    `${rule} is held by ${holders}, and nobody says how much of it. Break each rule under it: name what they let through in "in part" on its line in ${HELD}, or write "no hole known": true.`,
  ];
}

/** In words. A text that is longer has rules in it, and they need a heading. */
const LONGEST_INTRODUCTION = 300;

/** That a document says more under its title than an introduction does, where the map has no line. */
function problemsOfTitle(file, read) {
  const words = wordsUnderTitle(read(file) ?? '');
  if (words <= LONGEST_INTRODUCTION) return [];
  return [
    `${file} has ${words} words under its title, and nothing says what holds the rules in them. Put them under headings (\`##\`) of their own, each with its line in ${HELD}, and leave an introduction of at most ${LONGEST_INTRODUCTION} words.`,
  ];
}

/** What is wrong with the map, a sentence each that says what to do about it. */
export function problemsIn(world) {
  const lines = Object.entries(world.held).flatMap(([file, titles]) =>
    Object.entries(titles).map(([title, line]) => [`${file}#${title}`, line]),
  );
  return [
    ...lostRules(world),
    ...lines.flatMap(([rule, line]) => problemsOfLine(rule, line, world)),
    ...world.documents.flatMap((file) => problemsOfTitle(file, world.read)),
    ...mapOf(world).flatMap((heading) => problemsOfHeading(heading)),
  ];
}

/** The repository as `mapOf` and `problemsIn` read it. */
export async function repository() {
  const read = (path) =>
    existsSync(join(ROOT, path)) ? readFileSync(join(ROOT, path), 'utf8') : null;
  const questions = readdirSync(join(ROOT, QUESTIONS))
    .filter((name) => name.endsWith('.json'))
    .flatMap((name) => JSON.parse(read(`${QUESTIONS}/${name}`)));
  return {
    documents: DOCUMENTS,
    practices: await loadPractices(),
    questions,
    held: JSON.parse(read(HELD)),
    read,
  };
}

const COLUMNS = {
  check: 'check',
  both: 'check and review',
  review: 'review',
  text: 'text',
  nothing: 'nothing',
};

function printTable(headings) {
  const files = [...new Set(headings.map(({ file }) => file))];
  const width = Math.max(...files.map((file) => file.length));
  const print = (name, cells) => {
    const titles = [...Object.values(COLUMNS), 'in part'];
    console.log(name.padEnd(width), ...cells.map((c, i) => `${c}`.padStart(titles[i].length + 1)));
  };
  const count = (some) => [
    ...Object.keys(COLUMNS).map((kind) => some.filter((h) => holderOf(h) === kind).length),
    some.filter(({ left }) => left).length,
  ];
  print('Headings held by', [...Object.values(COLUMNS), 'in part']);
  for (const file of files) print(file, count(headings.filter((h) => h.file === file)));
  print('All', count(headings));
  console.log(
    '\nIn part: of the headings to its left, those with a rule that nothing sees.\n' +
      'Headings with no rule under them are not counted. For what holds each: node scripts/checks/repo/rules-held.mjs <file>',
  );
}

function printDocument(headings) {
  for (const heading of headings) {
    const { title, practices, questions, checks, left, hasNoKnownHole, text, isBackground } =
      heading;
    console.log(`\n${title}`);
    const print = (label, value) => value && console.log(`  ${label.padEnd(8)} ${value}`);
    print('check', [...practices.map((id) => `practice ${id}`), ...checks].join(', '));
    print('review', questions.join(', '));
    print('left', left ?? (hasNoKnownHole ? 'nothing that we know of' : undefined));
    print('text', text);
    print('-', isBackground && 'no rule');
    print('NOTHING', holderOf(heading) === 'nothing' && 'holds it');
  }
}

const USAGE = `
node scripts/checks/repo/rules-held.mjs          a line for each document
node scripts/checks/repo/rules-held.mjs <file>   its headings, and what holds each
`;

if (isMain(import.meta.url)) {
  const { positionals } = readCommandLine(USAGE, { allowPositionals: true });
  const [only] = positionals;
  const headings = mapOf(await repository());
  const chosen = headings.filter(({ file }) => file === only);
  if (!only) printTable(headings);
  else if (chosen.length > 0) printDocument(chosen);
  else {
    console.error(`${only} is not in the map. Its documents:\n  ${DOCUMENTS.join('\n  ')}`);
    process.exit(1);
  }
}
