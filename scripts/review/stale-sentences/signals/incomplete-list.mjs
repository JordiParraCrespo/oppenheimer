/**
 * A list that has the neighbours and not the new one: "a heartbeat carries the
 * load, the memory and the free disk", once it carries the battery too.
 */
import { additionsIn } from '../additions.mjs';
import { isTelling, wordsOf } from '../change.mjs';

/** Naming fewer of them is a mention, not a list. */
const SMALLEST_SHARE = 1 / 5;
/** Below this strength, words that everybody says came together by chance. */
const WEAKEST = 5;
/** The names of these are written out by whoever means them, where the ones of a field are said in words. */
const WRITTEN_OUT = new Set(['files', 'folders', 'routes']);
/** What is left of a list's strength where nothing speaks of what the names belong to. */
const ELSEWHERE = 0.3;

export default function incompleteLists(change) {
  const lists = additionsIn(change).map(listOf);
  const byWord = membersByWord(lists, change.rarityOf);
  return change.sentences.flatMap((sentence) => {
    const [best] = [...namedIn(sentence, byWord)]
      .filter(([list]) => !list.added.some((member) => isSaidIn(sentence.words, member)))
      .map(([list, members]) => ({ list, run: longestRun(sentence, members, list.isWrittenOut) }))
      .filter(
        ({ list, run }) => run.length > 1 && run.length >= SMALLEST_SHARE * list.members.length,
      )
      .map((found) => ({ ...found, strength: strengthOf(found, sentence, change.rarityOf) }))
      .filter(({ strength }) => strength >= WEAKEST)
      .sort((a, b) => b.strength - a.strength);
    return best ? [{ sentence, strength: best.strength, why: whyOf(best) }] : [];
  });
}

const isSaidIn = (words, member) => member.words.every((word) => words.has(word));

const withoutEnding = (name) => name.replace(/\.(tsx?|mjs|go|mdx?)$/, '');
/** What a field's name says of its unit or its kind, and a sentence about it leaves out. */
const UNSAID = wordsOf('is has on at bytes millis ms seconds percent');

function memberOf(name) {
  const words = [...wordsOf(withoutEnding(name))];
  const said = words.filter((word) => !UNSAID.has(word));
  return { name: withoutEnding(name), words: said.length > 0 ? said : words };
}

/** What a component calls when something happens is a list of its own, beside what it shows. */
const isCallback = (name) => /^on[A-Z]/.test(name);

/** An addition, with the words that name each member and the ones that name the list. */
function listOf({ of, name, path, added, siblings }) {
  const isWrittenOut = WRITTEN_OUT.has(of);
  const members = siblings
    .filter((sibling) => added.some((one) => isCallback(one) === isCallback(sibling)))
    .map(memberOf)
    .filter(({ words }) => words.length > 0);
  const place = path
    .replace(/\.\w+$/, '')
    .split('/')
    .slice(-2)
    .join(' ');
  const subject = [...wordsOf(isWrittenOut ? place : `${place} ${name}`)].filter(isTelling);
  return {
    called: `the ${of} of ${name}`,
    isWrittenOut,
    members,
    added: added.map(memberOf),
    subject,
  };
}

/** Every member under its rarest word, so that a sentence is only asked about the few it may name. */
function membersByWord(lists, rarityOf) {
  const entries = lists.flatMap((list) => list.members.map((member) => ({ list, member })));
  return Map.groupBy(entries, ({ member }) =>
    member.words.reduce((a, b) => (rarityOf(b) > rarityOf(a) ? b : a)),
  );
}

/** By list, the members whose words a sentence has. */
function namedIn({ words }, byWord) {
  const named = [...words]
    .flatMap((word) => byWord.get(word) ?? [])
    .filter(({ member }) => isSaidIn(words, member));
  const lists = Map.groupBy(named, ({ list }) => list);
  return new Map([...lists].map(([list, entries]) => [list, entries.map(({ member }) => member)]));
}

/** Where one item of an enumeration ends: `its status (running or idle), its next run and its owner` has five. */
const BETWEEN_ITEMS = /[,;:()|·\n]+|\s(?:and|or|then|plus|over|with|—)\s/;

/**
 * The members that items side by side name, one each, in the longest such run:
 * a list names its members in a row, where prose has them here and there. One
 * item between two may be something else.
 */
function longestRun(sentence, members, areWrittenOut) {
  const between = sentence.block.isFenced ? /[\s,|]+/ : BETWEEN_ITEMS;
  const items = sentence.text.split(between).filter((item) => item.trim());
  let longest = [];
  let run = [];
  let isGap = false;
  let left = members;
  for (const item of items) {
    const words = wordsOf(item);
    const written = namesIn(item, sentence);
    const named = left.filter((member) =>
      areWrittenOut ? written.has(member.name) : isSaidIn(words, member),
    );
    if (named.length > 0) {
      run.push(named.reduce((a, b) => (b.words.length > a.words.length ? b : a)));
      left = left.filter((member) => !named.includes(member));
    } else if (isGap) {
      run = [];
    }
    isGap = named.length === 0;
    if (run.length > longest.length) longest = [...run];
  }
  return longest;
}

/**
 * The names an item writes out: in code marks or as a path in prose, where
 * `forms` is also a word, and every one in a table or a drawn tree.
 */
function namesIn(item, { text, block }) {
  const isListing = block.kind === 'list' || block.isFenced || text.startsWith('|');
  const written = isListing ? item : (item.match(/`[^`]+`|\S*\/\S*/g) ?? []).join(' ');
  const names = written.match(/[\w@][\w@.-]*/g) ?? [];
  return new Set(names.flatMap((name) => [name, withoutEnding(name), name.replace(/\.$/, '')]));
}

/** Rarer names, more of the list, and a sentence that speaks of what they belong to. */
function strengthOf({ run, list: { members, subject } }, { words, path }, rarityOf) {
  const total = (all) => all.reduce((sum, word) => sum + rarityOf(word), 0);
  const around = wordsOf(path);
  const said = subject.filter((word) => words.has(word) || around.has(word));
  const onSubject = subject.length === 0 ? 1 : total(said) / total(subject);
  const named = total(run.flatMap((member) => member.words));
  const share = run.length / members.length;
  return named * Math.sqrt(share) * (ELSEWHERE + (1 - ELSEWHERE) * onSubject);
}

const MOST_NAMED = 3;

function whyOf({ run, list: { called, added } }) {
  const names = run.map(({ name }) => name);
  const more = names.length > MOST_NAMED ? ` and ${names.length - MOST_NAMED} more` : '';
  return `lists ${names.slice(0, MOST_NAMED).join(', ')}${more} of ${called}, not ${added[0].name}`;
}
