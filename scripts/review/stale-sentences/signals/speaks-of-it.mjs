/**
 * A sentence that speaks of what the change is about. It weighs more when it is
 * easy to make untrue: when it counts a kind of thing the change adds one of
 * ("the two routes"), or rules out all the rest ("and nothing else").
 */
import { wordsIn } from '../../../practices/support/constants.mjs';
import { additionsIn } from '../additions.mjs';
import { isTelling } from '../change.mjs';

const COUNTS_OR_RULES_OUT = 2;
const IN_A_TOUCHED_FILE = 1.5;
/** Below this share of the closest sentence, one only has a word in common with the change. */
const SMALLEST_SHARE = 0.4;

export default function speaksOfIt(change) {
  const touched = new Set(change.touched);
  const kinds = kindsAdded(change);
  const found = change.sentences
    .filter(({ closeness }) => closeness > 0)
    .map((sentence) => {
      const claim = claimOf(sentence.text, kinds);
      const nearness = touched.has(sentence.path) ? IN_A_TOUCHED_FILE : 1;
      return { sentence, claim, strength: sentence.closeness * claim.weight * nearness };
    });
  const strongest = found.reduce((most, { strength }) => Math.max(most, strength), 0);
  return found
    .filter(({ strength }) => strength >= SMALLEST_SHARE * strongest)
    .map((entry) => ({ ...entry, why: whyOf(entry, change.subject) }));
}

const RULES_OUT =
  /\b(?:and nothing(?: else| but| more)?|nothing (?:else|but|more)|no other|(?:nobody|no one|nowhere) else|beyond)\b/i;
/** Shown in the reason, and worth no more: every third sentence here has one. */
const ALWAYS =
  /\b(?:nothing|only|never|none|every|always|until|no|both|neither|alone|nobody|once|either|exactly)\b/i;

/** What a sentence says that a change makes untrue most easily, `{ weight, said, isCount }`. */
function claimOf(text, kinds) {
  const counted = countOf(text, kinds);
  if (counted) return { weight: COUNTS_OR_RULES_OUT, said: counted, isCount: true };
  const [rulesOut] = RULES_OUT.exec(text) ?? [];
  if (rulesOut) return { weight: COUNTS_OR_RULES_OUT, said: rulesOut };
  const [always] = ALWAYS.exec(text) ?? [];
  return { weight: 1, said: always };
}

const MOST_WORDS_SHOWN = 3;

function whyOf({ sentence, claim }, subject) {
  if (claim.isCount) return `says "${claim.said}", and the change adds one`;
  const asWritten = sentence.text.match(/[A-Za-z\d]+/g);
  const written = new Map(asWritten.flatMap((said) => wordsIn(said).map((word) => [word, said])));
  const shared = [...subject.keys()].filter((word) => written.has(word));
  const about = [...new Set(shared.map((word) => written.get(word)))].slice(0, MOST_WORDS_SHOWN);
  const verb = claim.said ? `says "${claim.said}" of` : 'speaks of';
  return `${verb} ${about.join(', ')}`;
}

const COUNT =
  /(?<![\d.,])\b(?:two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|\d{1,2})\b((?:\s+[^\s.,;:()]+){0,2}?)\s+`?([a-z]+s)\b/gi;

/** `two share routes`, when a route is a kind of thing the change adds. */
function countOf(text, kinds) {
  const counts = [...text.matchAll(COUNT)];
  return counts.find(
    ([, between, noun]) => kinds.has(wordsIn(noun)[0]) && wordsIn(between).every(isTelling),
  )?.[0];
}

/** What a new file brings, when people do not call it by how the file's name ends. */
const ALSO_BRINGS = {
  controller: ['route', 'endpoint'],
  'domain-event-handler': ['listener'],
  'orm-entity': ['table'],
  processor: ['queue', 'job'],
};

/** The kinds of thing the change adds one of, each in the singular. */
function kindsAdded(change) {
  const endings = change.touched
    .filter((path) => change.tree.before(path) === null)
    .flatMap((path) => path.split('/').at(-1).split('.').slice(1, -1));
  return new Set([
    ...endings.flatMap((ending) => [...wordsIn(ending), ...(ALSO_BRINGS[ending] ?? [])]),
    ...additionsIn(change).flatMap(kindsOfList),
  ]);
}

/**
 * `value` and `state` for the values of `HostStatus`; `field` alone for the
 * fields of `HostRow`, which has no row more. Nearly every change adds a file:
 * whoever says "two files" means others.
 */
function kindsOfList({ of, name }) {
  if (of === 'files' || of === 'folders') return [];
  const [last] = /([A-Z]?[a-z\d]+|[A-Z\d]+)$/.exec(name) ?? [''];
  const [kind] = wordsIn(last);
  const isPlural = kind !== last.toLowerCase();
  return [...wordsIn(of), ...(of !== 'fields' || isPlural ? [kind] : [])];
}
