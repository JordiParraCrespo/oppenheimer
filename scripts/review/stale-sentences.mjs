#!/usr/bin/env node
/**
 * The sentences a change may have made untrue and did not touch: the comment
 * that still counts two routes, the guide that lists the states without the new
 * one. A list to go through and never a verdict, so it fails nothing.
 *
 * What it looks for is in `scripts/review/stale-sentences/signals/`, one file each.
 * `--help` lists its flags.
 */
import { fileURLToPath } from 'node:url';
import { branchBase, git } from '../../.agents/hooks/branch.mjs';
import { readCommandLine } from '../../.agents/hooks/command-line.mjs';
import { isMain } from '../../.agents/hooks/is-main.mjs';
import { checkoutSince } from '../practices/support/checkout-since.mjs';
import { shortened } from '../practices/support/text.mjs';
import { readChange } from './stale-sentences/change.mjs';
import incompleteLists from './stale-sentences/signals/incomplete-list.mjs';
import overChangedCode from './stale-sentences/signals/over-changed-code.mjs';
import permissionsAsked from './stale-sentences/signals/permission-asked.mjs';
import portOfIt from './stale-sentences/signals/port-of-it.mjs';
import speaksOfIt from './stale-sentences/signals/speaks-of-it.mjs';
import usedElsewhere from './stale-sentences/signals/used-elsewhere.mjs';

const ROOT = fileURLToPath(new URL('../..', import.meta.url)).replace(/\/$/, '');

/** Each takes the change as `readChange` reads it and answers `{ sentence, strength, why }` for what it finds. */
const SIGNALS = [
  incompleteLists,
  speaksOfIt,
  overChangedCode,
  usedElsewhere,
  portOfIt,
  permissionsAsked,
];

/** Added to a place, so that a signal's first sentence is worth two of its seventh and not seven. */
const EVENS_OUT = 6;

/**
 * What the signals find in the change of a tree, `{ sentence, points, reasons }`,
 * the best first. How strong one finds a sentence means nothing beside another
 * signal, so each votes with the order it puts its own in, and every vote is equal.
 */
export function staleSentences(tree) {
  const change = readChange(tree);
  const found = new Map();
  for (const signal of SIGNALS) {
    const inOrder = signal(change).sort((a, b) => b.strength - a.strength);
    inOrder.forEach(({ sentence, why }, place) => {
      const entry = found.get(sentence) ?? { sentence, points: 0, reasons: [] };
      const points = 1 / (EVENS_OUT + place);
      entry.points += points;
      entry.reasons.push({ why, points });
      found.set(sentence, entry);
    });
  }
  return [...found.values()].sort((a, b) => b.points - a.points);
}

const MOST_LISTED = 60;
/** In characters. The line is there for whoever wants the rest. */
const LONGEST_SENTENCE = 240;

/** The list as text, file by file from the one with the best sentence on, and how many it leaves out. */
export function listOf(found, { most = MOST_LISTED, longest = LONGEST_SENTENCE } = {}) {
  const files = Map.groupBy(found.slice(0, most), ({ sentence }) => sentence.path);
  return {
    text: [...files.values()].map((inFile) => fileText(inFile, longest)).join('\n\n'),
    left: Math.max(0, found.length - most),
  };
}

/** The sentences of one file as they stand in it, each run of them over the reason it has in common. */
function fileText(found, longest) {
  const entries = found
    .toSorted((a, b) => a.sentence.line - b.sentence.line)
    .map(({ sentence, reasons }) => ({ said: saidText(sentence, longest), why: whyText(reasons) }));
  return entries
    .flatMap(({ said, why }, i) => (entries[i + 1]?.why === why ? [said] : [said, `    ${why}`]))
    .join('\n');
}

const saidText = ({ path, line, text }, longest) => `${path}:${line}  ${shortened(text, longest)}`;

const MOST_REASONS = 2;

const whyText = (reasons) =>
  reasons
    .toSorted((a, b) => b.points - a.points)
    .slice(0, MOST_REASONS)
    .map(({ why }) => why)
    .join('; ');

/** The list for what a checkout changes since a commit. */
export const listFor = (root, base, limits) =>
  listOf(staleSentences(checkoutSince(root, base)), limits);

const USAGE = `
node scripts/review/stale-sentences.mjs
  --base <commit>   since that commit, for a branch cut from another branch
  --most <n>        how many to list; ${MOST_LISTED} when it is left out
`;

function main() {
  const { values } = readCommandLine(USAGE, {
    options: { base: { type: 'string' }, most: { type: 'string', default: `${MOST_LISTED}` } },
  });
  const most = Number(values.most);
  if (!Number.isInteger(most) || most < 1) throw new Error('--most takes a whole number');
  const base = values.base ? git(ROOT, 'merge-base', values.base, 'HEAD').trim() : branchBase(ROOT);
  const { text, left } = listFor(ROOT, base, { most });
  if (text === '') {
    console.log('No sentence outside this change speaks of what it does.');
    return;
  }
  console.log(`${text}\n\nIs each one still true? Left out, with less reason to be here: ${left}.`);
}

if (isMain(import.meta.url)) {
  try {
    main();
  } catch (error) {
    console.error(`stale-sentences: ${error.message}`);
    process.exit(2);
  }
}
