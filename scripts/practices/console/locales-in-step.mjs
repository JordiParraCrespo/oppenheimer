/**
 * A message that one language lacks is shown in English in the middle of a
 * Spanish screen, and nothing else sees it: `t()` is typed over English alone.
 * This compares every language with the others, by key and by what a message is
 * given. Which plural forms a language needs is for `check-plurals.mjs` to say,
 * so the forms of one message are read here as one.
 */
import { basename } from 'node:path/posix';
import { isCopy, languageOf, messagesIn } from '../support/messages.mjs';

const TRANSLATIONS = 'packages/translations';
/** The areas that every language has. The landing page's copy is none of them: it is English alone. */
const NAMESPACES = `${TRANSLATIONS}/namespaces.json`;
const PLURAL = /_(zero|one|two|few|many|other)$/;

/** What a message is given: `{{count}}`, and the tags that a component draws, `<link>…</link>`. */
const givenIn = (text) =>
  [...text.matchAll(/\{\{-? *(\w+)|<\/(\w+)>/g)].map(([, name, tag]) =>
    name ? `{{${name}}}` : `<${tag}>`,
  );

/** What each message of a file is given, by its key. */
function givenByKey(file) {
  const messages = Map.groupBy(messagesIn(file), ({ key }) => key.replace(PLURAL, ''));
  return new Map(
    [...messages].map(([key, forms]) => [key, forms.flatMap(({ text }) => givenIn(text))]),
  );
}

export default {
  rule: 'packages/translations/AGENTS.md#Conventions',
  fix:
    'Write the message in every language in the same change, under the same key and with the same ' +
    '`{{parameters}}`, then `pnpm --filter @oppenheimer/translations assemble`.',
  reads: isCopy,
  prepare(tree) {
    const files = tree
      .list(`${TRANSLATIONS}/`)
      .filter((path) => isCopy(path) && tree.read(path) !== null)
      .map((path) => ({ path, text: tree.read(path) }));
    return {
      namespaces: new Set(JSON.parse(tree.read(NAMESPACES) ?? '[]')),
      languages: new Set(files.map(({ path }) => languageOf(path))),
      messages: new Map(files.map((file) => [file.path, givenByKey(file)])),
    };
  },
  file(file) {
    const { namespaces, languages, messages } = file.facts;
    if (!namespaces.has(basename(file.path, '.json'))) return;
    for (const language of languages) {
      const there = messages.get(`${TRANSLATIONS}/${language}/${basename(file.path)}`);
      for (const { key, text, line } of messagesIn(file)) {
        const given = there?.get(key.replace(PLURAL, ''));
        const left = givenIn(text).filter((name) => !given?.includes(name));
        if (!given) file.hit(line, `${key} is missing in "${language}"`);
        else if (left.length > 0) file.hit(line, `${key} leaves out ${left} in "${language}"`);
      }
    }
  },
};
