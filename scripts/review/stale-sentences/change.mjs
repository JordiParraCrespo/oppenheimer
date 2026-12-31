/**
 * What the signals know of a change: which files it touches, every sentence it
 * leaves standing, and the words it is about.
 */
import { wordsIn } from '../../practices/support/constants.mjs';
import { isGenerated, isSpec } from '../../practices/support/paths.mjs';
import { isRead, sentencesIn } from './sentences.mjs';

/** The English says it all; the other languages say it again. */
const OTHER_LANGUAGE = /^packages\/translations\/(?!en\/)/;

/** The specs of a unit describe a test and are read beside it. The ones of `e2e/` tell what the product does. */
const isUnitSpec = (path) =>
  path.endsWith('_test.go') || (isSpec(path) && !path.startsWith('e2e/'));

/**
 * `tree` answers `list('')`, `changed()`, `read(path)` and `before(path)`, as the
 * practices' do (`scripts/checks/repo/practices.mjs`).
 *
 * A sentence is `{ path, line, end, text, block, words, closeness }`: `words` are
 * a set, each singular, and `closeness` is how much of what it says is about
 * the change.
 */
export function readChange(tree) {
  const changed = new Set(tree.changed());
  const touched = [...changed].filter(
    (path) => !isUnitSpec(path) && !OTHER_LANGUAGE.test(path) && !isGenerated(path),
  );
  const paths = tree.list('').filter((path) => isRead(path) && !isUnitSpec(path));
  const before = touched.filter(isRead).flatMap((path) => sentencesOf(path, tree.before(path)));
  const now = paths.flatMap((path) => sentencesOf(path, tree.read(path)));
  const saidBefore = new Set(before.map(({ text }) => text));
  const saidNow = new Set(now.map(({ text }) => text));
  const isOwn = ({ path, text }) => changed.has(path) && !saidBefore.has(text);
  const sentences = now.filter((sentence) => !isOwn(sentence));
  const own = [...now.filter(isOwn), ...before.filter(({ text }) => !saidNow.has(text))];
  const rarityOf = rarityIn(sentences);
  const subject = subjectOf(touched, own, rarityOf);
  for (const sentence of sentences) sentence.closeness = closenessOf(sentence.words, subject);
  return { tree, touched, sentences, rarityOf, subject };
}

const sentencesOf = (path, text) =>
  (text === null ? [] : sentencesIn(path, text)).map((sentence) => ({
    ...sentence,
    path,
    words: wordsOf(sentence.text),
  }));

const known = new Map();

/** `wordsIn`, each word worked out once: the repository says two million, and twenty-six thousand different ones. */
export function wordsOf(text) {
  const words = new Set();
  for (const [written] of text.matchAll(/[A-Za-z\d]+/g)) {
    if (!known.has(written)) known.set(written, wordsIn(written).filter(Boolean));
    for (const word of known.get(written)) words.add(word);
  }
  return words;
}

/** How rare a word is among all the sentences: 0 in each of them, about 11 in a single one. */
function rarityIn(sentences) {
  const counts = new Map();
  for (const { words } of sentences) {
    for (const word of words) counts.set(word, (counts.get(word) ?? 0) + 1);
  }
  return (word) => Math.log(sentences.length / (counts.get(word) ?? 1));
}

/** Words that never tell what a sentence is about. */
const LITTLE = wordsOf(
  `the a an of to is are was were be been in and for it its this that these those not no with when by
  on or from as at if then than so but which who whom whose what how why where there here one two
  three both all any each every other another only also just more most less least own same such can
  could may might must will would should shall do does did done has have had having into onto out over
  under up down off about after before between during until while once again still never always none
  nothing without within per via etc new old use uses used using get gets set sets make makes made say
  says said show shows see read write take give put keep go come run their they them your you our
  because since instead rather else even already yet ever`,
);
export const isTelling = (word) => word.length > 2 && !LITTLE.has(word) && !/^\d/.test(word);

const MOST_SUBJECT_WORDS = 60;

/**
 * The words the change is about, each with its weight, 1 for the first: the ones
 * that most of its files say in what they gain or lose, and few other sentences.
 */
function subjectOf(touched, own, rarityOf) {
  const said = new Map(touched.map((path) => [path, wordsOf(nameOf(path))]));
  for (const { path, words } of own) for (const word of words) said.get(path)?.add(word);
  const files = new Map();
  for (const words of said.values()) {
    for (const word of words) files.set(word, (files.get(word) ?? 0) + 1);
  }
  const weighed = [...files]
    .filter(([word]) => isTelling(word))
    .map(([word, count]) => [word, Math.log(1 + count) * rarityOf(word)])
    .sort(([, a], [, b]) => b - a)
    .slice(0, MOST_SUBJECT_WORDS);
  const [[, first] = []] = weighed;
  return new Map(weighed.map(([word, weight]) => [word, weight / first]));
}

/** `hosts-settings/host-row` for `apps/web/src/hosts/screens/hosts-settings/host-row.tsx`: what a file is about, without its kind. */
const nameOf = (path) => path.replace(/^.*?([^/]*\/)?([^/.]+)[^/]*$/, '$1$2');

/** A sentence shorter than this says too little for one shared word to count in full. */
const FEW_WORDS = 8;

function closenessOf(words, subject) {
  let shared = 0;
  for (const word of words) shared += subject.get(word) ?? 0;
  return shared / Math.sqrt(Math.max(FEW_WORDS, [...words].filter(isTelling).length));
}
