#!/usr/bin/env node
/**
 * The practices a script can see, each one file in `scripts/practices/<area>/`. This
 * parses every source file git knows once and hands it to all of them.
 *
 * A practice is `export default { … }` with:
 *
 *  - `rule`: the document and the heading it is written under (`file#Heading`),
 *    so whoever is stopped can read why. The file's name is the practice's id,
 *    one in all the areas.
 *  - `fix`: what to write instead, in a sentence.
 *  - `reads(path)`: whether it reads that file (`support/paths.mjs`). One that
 *    is no source, a catalog of translations say, is read by `file` alone.
 *  - `on`: visitors by node kind, `{ ConditionalExpression(node, file) {} }`,
 *    and `file(file)` for one that wants the whole file. Both report with
 *    `file.hit(nodeOrLine, what)`.
 *  - `prepare(tree, { parse })`: runs once before the files, for one that has
 *    to read others first, or a file as it was before this branch (`tree`, see
 *    `checkoutTree` in `support/checkout.mjs`). What it returns is `file.facts`
 *    in the visitors.
 *  - `excusable: true`: a line may be right to break it. The comment above says
 *    so and why: `// allow(<id>): <why>`. Without it nothing excuses a hit, and
 *    neither does it one reported with `{ excusable: false }` as a third argument.
 *
 * What broke a practice before it was checked is in `<id>.ledger.json`, a count
 * for each file. A ledger only shrinks: more hits than it holds fail, and so do
 * fewer, until `--shrink` has written the lower number. They fail the branch
 * that made the entry too high, in whatever file it mended the hit. One that was
 * at least as much too high where the branch left main is a line at the end:
 * where two branches took a hit each out of one file, both wrote the same number,
 * and it is one too high once they are merged. More hits fail every branch.
 * Beside a file that had them on main already it says so, where none of them is
 * on a line that the branch added. A file that moved keeps its count, and
 * `--shrink` writes it under the new path. A number that is higher than where the
 * branch left main is not taken, unless the branch changes what the practice
 * counts by.
 *
 * A practice that throws is named with the file it was on, and fails the run
 * once the others have said what they found.
 *
 * `--help` lists the commands.
 */
import { existsSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { basename, join, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import ts from 'typescript';
import { readCommandLine } from '../../../.agents/hooks/command-line.mjs';
import { isCommentLine } from '../../../.agents/hooks/file-kinds.mjs';
import { isMain } from '../../../.agents/hooks/is-main.mjs';
import { ROOT } from '../../lib/checkout.mjs';
import { counted } from '../../lib/text.mjs';
import { checkoutTree } from '../../practices/support/checkout.mjs';
import { isSource } from '../../practices/support/paths.mjs';

const FOLDER = 'scripts/practices';
const PRACTICES = join(ROOT, FOLDER);

const SHRINK = 'node scripts/checks/repo/practices.mjs --shrink';

/** A reason short of this says nothing: "ok", "legacy", "see above". */
const MIN_REASON_CHARS = 15;

export function parse(path, text) {
  const kind = path.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
  return ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true, kind);
}

/** The comment lines directly above a line, and the line itself. */
function wordsAbove(lines, line) {
  const words = [lines[line - 1]];
  for (let i = line - 2; i >= 0 && isCommentLine(lines[i]); i -= 1) words.unshift(lines[i]);
  return words.join('\n');
}

/** Whether a comment on the hit's line, or above it or its statement, excuses it with a reason. */
function isExcused(practice, file, hit) {
  if (!practice.excusable) return false;
  const lines = [hit.line, hit.statementLine].filter(Boolean);
  const excuse = new RegExp(`allow\\(${practice.id}\\):\\s*(.+)`);
  return lines.some((line) => {
    const reason = wordsAbove(file.lines, line).match(excuse)?.[1] ?? '';
    return reason.replace(/\*\/\}?\s*$/, '').trim().length >= MIN_REASON_CHARS;
  });
}

/** One file as the practices see it. A file that is no source has its text and no nodes. */
function openFile(path, text) {
  const file = { path, text, lines: text.split('\n') };
  if (!isSource(path)) return file;
  const source = parse(path, text);
  const lineOf = (node) => source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1;
  return { ...file, source, lineOf, textOf: (node) => node.getText(source) };
}

function statementLineOf(file, node) {
  let current = node;
  while (current.parent && !ts.isStatement(current) && !ts.isClassElement(current)) {
    current = current.parent;
  }
  return file.lineOf(current);
}

/** What each practice's `prepare` answers. It reads files by itself, so when it throws the last one is named. */
function factsOf(practices, tree, attempt) {
  let last = 'nothing';
  const watched = {
    ...tree,
    read(path) {
      last = path;
      return tree.read(path);
    },
  };
  const where = () => `as it prepared, after it read ${last}`;
  const prepared = (practice) =>
    attempt(practice, where, () => practice.prepare?.(watched, { parse }));
  return new Map(practices.map((practice) => [practice, prepared(practice)]));
}

function rethrow({ error }) {
  throw error;
}

/**
 * Every hit in `tree.paths`, as `{ practice, path, line, what }`, in reading
 * order. A practice that throws is left out from there on, and `onCrash` is told
 * `{ practice, where, error }`.
 */
export function findHits(practices, tree, onCrash = rethrow) {
  const hits = [];
  const crashed = new Set();
  const attempt = (practice, where, run) => {
    if (crashed.has(practice)) return undefined;
    try {
      return run();
    } catch (error) {
      crashed.add(practice);
      return onCrash({ practice: practice.id, where: where(), error });
    }
  };
  const facts = factsOf(practices, tree, attempt);
  for (const path of tree.paths) {
    const reading = practices.filter((practice) => practice.reads(path));
    if (reading.length === 0) continue;
    const text = tree.read(path);
    if (text === null) continue;
    const opened = openFile(path, text);
    const where = () => `on ${path}`;
    const visitors = new Map();
    for (const practice of reading) {
      const file = {
        ...opened,
        facts: facts.get(practice),
        hit(at, what, { excusable = true } = {}) {
          const node = typeof at === 'number' ? null : at;
          const line = node ? opened.lineOf(node) : at;
          const statementLine = node ? statementLineOf(opened, node) : null;
          if (excusable && isExcused(practice, opened, { line, statementLine })) return;
          hits.push({ practice: practice.id, path, line, what });
        },
      };
      attempt(practice, where, () => {
        practice.file?.(file);
        for (const [kind, visit] of Object.entries(practice.on ?? {})) {
          const syntaxKind = ts.SyntaxKind[kind];
          if (syntaxKind === undefined) throw new Error(`no node kind ${kind}`);
          const visitor = (node) => attempt(practice, where, () => visit(node, file));
          visitors.set(syntaxKind, [...(visitors.get(syntaxKind) ?? []), visitor]);
        }
      });
    }
    if (visitors.size === 0 || !opened.source) continue;
    (function walk(node) {
      for (const visit of visitors.get(node.kind) ?? []) visit(node);
      ts.forEachChild(node, walk);
    })(opened.source);
  }
  return hits.sort((a, b) => a.path.localeCompare(b.path) || a.line - b.line);
}

/** Hits counted by file, the shape of a ledger. */
export function countByFile(hits) {
  const counts = {};
  for (const { path } of hits) counts[path] = (counts[path] ?? 0) + 1;
  return counts;
}

/**
 * What a ledger and the tree disagree on: `over`, files with more hits than it
 * holds, and `under`, entries that hold more than is left.
 */
export function compare(counts, ledger) {
  const over = Object.keys(counts).filter((path) => counts[path] > (ledger[path] ?? 0));
  const under = Object.keys(ledger).filter((path) => ledger[path] > (counts[path] ?? 0));
  return { over, under };
}

/** A ledger with each file under the path it has now. One that is under it already is what `--shrink` wrote. */
export function carriedOver(ledger, moves) {
  const entries = Object.entries(ledger);
  const moved = entries.filter(([path]) => moves.has(path));
  return Object.fromEntries([
    ...moved.map(([path, count]) => [moves.get(path), count]),
    ...entries.filter(([path]) => !moves.has(path)),
  ]);
}

const ledgerPath = ({ id, area }) => `${FOLDER}/${area}/${id}.ledger.json`;

/** The ledger in `tree`, in whatever area the practice was there. */
export function ledgerIn(tree, id) {
  const [path, another] = tree
    .list(`${FOLDER}/`)
    .filter((file) => basename(file) === `${id}.ledger.json`);
  if (another)
    throw new Error(
      `${id} has two ledgers, ${path} and ${another}. Keep the one beside the practice`,
    );
  try {
    return JSON.parse((path && tree.read(path)) ?? '{}');
  } catch (error) {
    throw new Error(
      `${path} is not JSON (${error.message}). Where a merge left both sides in it, keep the entries of both, the higher number where they differ, then run: ${SHRINK}`,
    );
  }
}

function writeLedger(practice, counts) {
  const path = join(ROOT, ledgerPath(practice));
  const sorted = Object.fromEntries(Object.entries(counts).sort(([a], [b]) => (a < b ? -1 : 1)));
  if (Object.keys(sorted).length === 0) rmSync(path, { force: true });
  else writeFileSync(path, `${JSON.stringify(sorted, null, 2)}\n`);
}

/** The folders beside the areas: the questions, and what the practices and the questions share. */
const NO_AREAS = new Set(['support', 'questions', 'jobs']);
/** The one script beside the folders that is no practice: it tries them all on a breach. */
const TRIAL = 'try.mjs';
/** What no practice goes without: why it stops somebody, what to write instead, and where it looks. */
const EACH_HAS = ['rule', 'fix', 'reads'];

/** Where each practice is, as `{ id, area }`. One that is not right in an area would be read by nobody. */
function findPractices() {
  const scripts = readdirSync(PRACTICES, { recursive: true })
    .filter((file) => file.endsWith('.mjs') && !file.includes('.test.') && file !== TRIAL)
    .map((file) => file.split(sep))
    .filter(([folder]) => !NO_AREAS.has(folder));
  const astray = scripts.find((names) => names.length !== 2);
  if (astray)
    throw new Error(
      `${FOLDER}/${astray.join('/')} is not in an area: a practice is ${FOLDER}/<area>/<id>.mjs`,
    );
  const found = scripts.map(([area, file]) => ({ id: basename(file, '.mjs'), area }));
  const twice = found.find(({ id }, at) => found.findIndex((other) => other.id === id) < at);
  if (twice) throw new Error(`two practices are called ${twice.id}. A practice goes by its name`);
  return found.sort((a, b) => (a.id < b.id ? -1 : 1));
}

/** Every practice, or the one named. */
export async function loadPractices(only) {
  return Promise.all(
    findPractices()
      .filter(({ id }) => !only || id === only)
      .map(async ({ id, area }) => {
        const path = `${FOLDER}/${area}/${id}.mjs`;
        const { default: practice } = await import(pathToFileURL(join(ROOT, path)).href);
        const missing = EACH_HAS.find((field) => !practice?.[field]);
        if (missing) {
          throw new Error(
            `${path} has no \`${missing}\`. The comment at the top of scripts/checks/repo/practices.mjs says what a practice has`,
          );
        }
        return { ...practice, id, area };
      }),
  );
}

/** The hits of one file that are on a line this branch added. */
function onAddedLines(hits, tree) {
  const added = tree.addedTo(hits[0].path);
  return hits.filter(({ line }) => added.has(line));
}

/** What to write instead, where the rule is, and how to say that a line is right to break it. */
export function adviceOf({ id, fix, rule, excusable }) {
  const lines = [`✗ ${id}: ${fix}`, `  Why: ${rule}`];
  // Some say it in `fix`, with when a line is right.
  if (excusable && !fix.includes('allow(')) {
    lines.push(
      `  Where the line is right as it is, say why in a sentence above it: \`// allow(${id}): <why>\`.`,
    );
  }
  return lines.join('\n');
}

/** What a practice counts by: its own file, and what several share. */
const codeOf = ({ id, area }) => [
  `${FOLDER}/${area}/${id}.mjs`,
  `${FOLDER}/support/`,
  'scripts/checks/repo/practices.mjs',
  '.agents/hooks/file-kinds.mjs',
];

/**
 * Whether the branch adds the practice, or changes it: it counts the old files otherwise than main
 * did. One that only moved to another area says what it said.
 */
const countsAnew = (practice, tree) =>
  tree
    .changed()
    .filter((path) => codeOf(practice).some((code) => path.startsWith(code)))
    .some((path) => tree.read(path) !== tree.before(path));

/** A ledger with no number above the one that it had. */
function withoutRaises(ledger, ledgerThen) {
  const entries = Object.entries(ledger);
  return Object.fromEntries(
    entries.map(([path, count]) => [path, Math.min(count, ledgerThen[path] ?? 0)]),
  );
}

/** Those of `paths` that were at least as far over their ledger, or below it, where the branch left main. */
function soOnMain(practice, paths, { ledger, counts }, { tree, before }) {
  if (paths.length === 0 || countsAnew(practice, tree)) return [];
  const ledgerThen = ledgerIn(before, practice.id);
  const then = { ...before, paths: paths.map(tree.pathBefore) };
  // Where it throws on an old file, that is not this branch's to mend.
  const countsThen = countByFile(findHits([practice], then, () => {}));
  const excess = (left, allowed, path) => (left[path] ?? 0) - (allowed[path] ?? 0);
  return paths.filter((path) => {
    const now = excess(counts, ledger, path);
    const was = excess(countsThen, ledgerThen, tree.pathBefore(path));
    return now > 0 ? now <= was : now >= was;
  });
}

/**
 * What one practice counts, held against its ledger: `over`, the files with more hits than is
 * `allowed`, and `tooHigh`, the entries that hold more than is left. Of both, `onMain` are those
 * that were so on main already, and `own` are the entries that this branch has to lower.
 */
function judge(practice, hits, { tree, before, isTold }) {
  const counts = countByFile(hits);
  const written = ledgerIn(tree, practice.id);
  const ledger = carriedOver(written, tree.moves);
  const ledgerThen = carriedOver(ledgerIn(before, practice.id), tree.moves);
  const allowed = countsAnew(practice, tree) ? ledger : withoutRaises(ledger, ledgerThen);
  const { over } = compare(counts, allowed);
  const { under } = compare(counts, ledger);
  const tooHigh = under.filter((path) => isTold(path) && !over.includes(path));
  const onMain = [
    ...soOnMain(practice, over, { ledger: allowed, counts }, { tree, before }),
    ...soOnMain(practice, tooHigh, { ledger, counts }, { tree, before }),
  ];
  const own = tooHigh.filter((path) => !onMain.includes(path));
  return { counts, written, ledger, ledgerThen, allowed, over, tooHigh, onMain, own };
}

/** Beside a file that is not this branch's to mend: its fix is a pull request of its own. */
const ON_MAIN_TOO =
  '  (broken on main too, where this branch left it: merge main, or see the `main-red` issue)';

/** Beside a file with more hits than it may have: what its lines do not show. */
function noteOn(path, hasNewLines, { ledger, ledgerThen, allowed, onMain }) {
  const [has, had, taken] = [ledger, ledgerThen, allowed].map((counts) => counts[path] ?? 0);
  if (has > taken) {
    return `  (this branch raised its number from ${had} to ${has}, which does not count: ${SHRINK} takes it back)`;
  }
  if (hasNewLines) return '';
  if (onMain.includes(path)) return ON_MAIN_TOO;
  if (had <= has) return '';
  return `  (none of these lines is new. Its number was ${had} where this branch left main, and is ${has}: where a merge took that out, put it back)`;
}

const linesOf = (text) => (text ?? '').split('\n').map((line) => line.trim());

/** Behind a hit: the file that its line was in, where the branch took it out of one that has fewer now. */
function whereFrom({ path, line }, tooHigh, tree) {
  const text = linesOf(tree.read(path))[line - 1];
  const from = tooHigh.find(
    (other) =>
      linesOf(tree.before(other)).includes(text) && !linesOf(tree.read(other)).includes(text),
  );
  return from ? ` (moved here from ${from}, and new here: mend it with the move)` : '';
}

function report(practice, hits, judged, tree) {
  const { ledger, allowed, over, tooHigh, onMain, own } = judged;
  if (over.length > 0) console.error(`\n${adviceOf(practice)}`);
  for (const path of over) {
    const all = hits.filter((hit) => hit.path === path);
    const onNewLines = onAddedLines(all, tree);
    const added = allowed[path] || onMain.includes(path) ? onNewLines : all;
    // There is none where the branch moved the code, or took a hit out.
    const shown = added.length > 0 ? added : all;
    const older = all.length - shown.length;
    const note = noteOn(path, onNewLines.length > 0, judged);
    console.error(`    ${path}${older ? `  (and ${older} from before this branch)` : ''}${note}`);
    for (const hit of shown) {
      console.error(`      line ${hit.line}: ${hit.what}${whereFrom(hit, tooHigh, tree)}`);
    }
  }
  for (const path of own) {
    const left = hits.filter((hit) => hit.path === path).length;
    console.error(
      `\n✗ ${practice.id}: ${path} is down to ${left} from ${ledger[path]}. Lock it in: ${SHRINK}`,
    );
  }
}

function reportCrash({ practice, where, error }) {
  const [said, ...stack] = String(error.stack ?? error).split('\n');
  const at = stack.find((line) => line.includes('/practices/')) ?? '';
  console.error(
    `\n✗ ${practice} threw ${where}, and was left out of this run: ${said}${at.replace(/^\s*/, ' ')}\n` +
      '  Where that file is as it should be, the check is wrong: mend it, with the case in its test.',
  );
}

/** The files whose entries are still under the path they left, each said once for all the ledgers it is in. */
function reportMoves(leftBehind, moves) {
  console.error(
    `\n✗ These files moved, and the ledgers have them where they were. Lock it in: ${SHRINK}`,
  );
  for (const path of leftBehind) console.error(`    ${path} is now ${moves.get(path)}`);
}

const USAGE = `
pnpm check:practices                                    every practice over the whole tree, and the tests that read it
node scripts/checks/repo/practices.mjs --changed              only the files this branch changed
node scripts/checks/repo/practices.mjs --only <id> [--list]   one practice; --list prints the ledger's hits too
node scripts/checks/repo/practices.mjs --shrink               lower the ledgers to what is left, where it is now
node scripts/checks/repo/practices.mjs --freeze <id>          the first ledger of a new practice
pnpm test:practices                                     the tests of this file, of each practice and of the review step
`;

async function main() {
  const { values } = readCommandLine(USAGE, {
    options: {
      changed: { type: 'boolean' },
      only: { type: 'string' },
      list: { type: 'boolean' },
      shrink: { type: 'boolean' },
      freeze: { type: 'string' },
    },
  });
  const { changed: changedOnly, shrink: isShrinking, freeze } = values;
  const only = freeze ?? values.only;
  const practices = await loadPractices(only);
  if (practices.length === 0) {
    throw new Error(`no practice in ${FOLDER}/ is called ${only}. It goes by the name of its file`);
  }
  if (freeze && existsSync(join(ROOT, ledgerPath(practices[0])))) {
    throw new Error(
      `${freeze} has a ledger, which only shrinks (--shrink). Where the practice itself finds more now, remove ${ledgerPath(practices[0])} first`,
    );
  }

  const tree = checkoutTree(ROOT);
  if (freeze && !countsAnew(practices[0], tree)) {
    throw new Error(
      `${freeze} is on main, and this branch does not change it: mend what it finds, a first ledger is for a new practice`,
    );
  }
  const paths = changedOnly ? tree.changed() : tree.list('');
  // One that moved is changed where it is now, and its entry was carried there.
  const touched = new Set([...tree.changed(), ...tree.removed()]);
  const crashes = [];
  const found = findHits(practices, { ...tree, paths }, (crash) => crashes.push(crash));
  // What one that threw had found by then is no count of the tree.
  const whole = practices.filter(({ id }) => !crashes.some(({ practice }) => practice === id));

  let failed = crashes.length > 0;
  let known = 0;
  let tooHighBefore = 0;
  const leftBehind = new Set();
  const before = tree.treeBefore();
  // With part of the tree read, the entries of the other files say nothing.
  const isTold = (path) => !changedOnly || touched.has(path);
  for (const practice of whole) {
    const hits = found.filter((hit) => hit.practice === practice.id);
    known += hits.length;
    if (freeze) {
      const counts = countByFile(hits);
      writeLedger(practice, counts);
      console.log(`${practice.id}: ${hits.length} hits in ${Object.keys(counts).length} files.`);
      continue;
    }
    if (values.list) {
      for (const { path, line, what } of hits) console.log(`${path}:${line}  ${what}`);
    }
    const judged = judge(practice, hits, { tree, before, isTold });
    const { counts, written, allowed, over, tooHigh } = judged;
    // What `--shrink` lowers is nobody's to lower any more.
    const own = isShrinking ? [] : judged.own;
    if (isShrinking) {
      const lower = tooHigh.map((path) => [path, counts[path] ?? 0]);
      const next = { ...allowed, ...Object.fromEntries(lower) };
      writeLedger(practice, Object.fromEntries(Object.entries(next).filter(([, n]) => n > 0)));
    } else {
      tooHighBefore += tooHigh.length - own.length;
      for (const path of Object.keys(written)) if (tree.moves.has(path)) leftBehind.add(path);
    }
    if (over.length + own.length === 0) continue;
    failed = true;
    report(practice, hits, { ...judged, own }, tree);
  }
  if (leftBehind.size > 0) reportMoves(leftBehind, tree.moves);
  crashes.forEach(reportCrash);
  if (failed || leftBehind.size > 0) process.exit(1);
  const read = changedOnly
    ? `the ${counted(paths.length, 'file')} that this branch changed`
    : 'the whole tree';
  // A handler throws a new code, and it is the controller that has to say so.
  const rest = changedOnly
    ? ' A change can break a file that it does not touch: `pnpm check:practices` reads them all.'
    : '';
  console.log(
    `${practices.length} practices hold in ${read}; ${known} known hits are left in their ledgers.${rest}`,
  );
  if (tooHighBefore > 0) {
    // Beginning like this, a line reaches the report (`REMARK` in `scripts/ci/run.mjs`).
    console.log(
      `⚠ Ledger entries that were too high before this branch: ${tooHighBefore}. A new breach there passes. Lower them: ${SHRINK}`,
    );
  }
}

if (isMain(import.meta.url)) {
  try {
    await main();
  } catch (error) {
    // A TypeError or the like is a mistake in here or in a practice, and its trace says where.
    if (error.name !== 'Error') throw error;
    console.error(`check-practices: ${error.message}`);
    process.exit(2);
  }
}
