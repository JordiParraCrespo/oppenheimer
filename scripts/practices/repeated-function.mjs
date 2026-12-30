/**
 * A function written again under this name or another: how a key is read out of the settings, what
 * counts as an object in an answer from outside, where a text is cut. One of the two is mended later
 * and the other is not. Most are of one to five lines, and `check:duplication` sees a copy from ten up.
 */
import { posix } from 'node:path';
import { canImport, canShare, filesOf, homeOf, packageOf, SHARED } from './support/constants.mjs';
import { isProduction } from './support/paths.mjs';

/** Below this it is one step that any two files may name: `(row) => row.id`, an empty function. */
const LEAST_CHARS = 40;

/** What stands at the top of a file, by its name. Biome starts each at the first column. */
const DECLARES =
  /^(?:export )?(?:default )?(?:async )?(?:function\*?|const|let|class|interface|type|enum) (\w+)/;
const IS_FUNCTION =
  /^(?:async )?function\*? \w+|^const \w+(?:: [^=]+)? = (?:async )?(?:<[^>]*>)?(?:\([\s\S]*?\)(?:: [^=]+)?|\w+) =>/;

/** The first column of a line that goes on with what is above it: its closing bracket. */
const GOES_ON = /^[\s})\]]/;

const IMPORT = /^import (?:type )?([^;]*?) from '([^']+)';/gm;
const OF_SHARED = /^(?:packages|@oppenheimer)\/shared(?:\/|$)/;
const COMMENTS = /\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm;
/** What may be a name that the file declares or imports: a word that no dot or quote stands before. */
const NAMES = /(?<![.'\w])[A-Za-z_]\w*/g;
/** The file that one platform reads in place of another has to say the same names again. */
const PLATFORM = /\.(?:ios|android|native|web)(?=\.tsx?$)/;

/** A declaration without its comments, its layout and whether it is exported, its own name left out. */
const shapeOf = (text, name) =>
  text
    .replace(COMMENTS, '')
    .replace(/^(export )?(default )?/, '')
    .replaceAll(new RegExp(`\\b${name}\\b`, 'g'), '_')
    .replace(/\s+/g, '')
    .replace(/,(?=[)\]}])/g, '');

/** Each declaration at the top of a file: its name, its first line (from 1) and its text. */
function declarationsOf(text) {
  const lines = text.split('\n');
  return lines.flatMap((line, start) => {
    const name = line.match(DECLARES)?.[1];
    if (!name) return [];
    let end = start + 1;
    while (end < lines.length && lines[end] !== '' && GOES_ON.test(lines[end])) end += 1;
    // A blank line inside a body is followed by one that is still indented.
    while (lines[end] === '' && end + 1 < lines.length && GOES_ON.test(lines[end + 1])) {
      end += 1;
      while (end < lines.length && lines[end] !== '' && GOES_ON.test(lines[end])) end += 1;
    }
    return [{ name, line: start + 1, text: lines.slice(start, end).join('\n').trimEnd() }];
  });
}

/** What each name that a file imports stands for: the file or the package it comes from. */
function importsOf(path, text) {
  const from = new Map();
  for (const [, names, source] of text.matchAll(IMPORT)) {
    const file = source.startsWith('.') ? posix.join(posix.dirname(path), source) : source;
    // Shared's own files reach by path what everybody else has from the package.
    const target = OF_SHARED.test(file) ? SHARED : file;
    for (const name of names.match(/\w+/g) ?? []) from.set(name, target);
  }
  return from;
}

/**
 * Each function at the top of a file, with a key that two of them share when they do the same: what
 * they say, and what the names in it stand for. `PROMPTS[id]` is another function where `PROMPTS` is
 * another table.
 */
function functionsOf({ path, text }) {
  const declared = declarationsOf(text);
  const imported = importsOf(path, text);
  const shapes = new Map(declared.map((one) => [one.name, shapeOf(one.text, one.name)]));
  const meaningOf = (word) => imported.get(word) ?? shapes.get(word);
  return declared.flatMap((one) => {
    const bare = one.text.replace(/^(export )?(default )?/, '');
    // An overload ends at its semicolon, and the one with the body says it all.
    if (!IS_FUNCTION.test(bare) || (bare.includes('function') && !bare.endsWith('}'))) return [];
    const shape = shapes.get(one.name);
    if (shape.length < LEAST_CHARS) return [];
    const words = new Set(one.text.replace(COMMENTS, '').match(NAMES));
    words.delete(one.name);
    const meanings = [...words].sort().flatMap((word) => meaningOf(word) ?? []);
    return [
      { ...one, isExported: one.text.startsWith('export '), key: [shape, ...meanings].join('\n') },
    ];
  });
}

function copiesByKey(tree) {
  const functions = new Map();
  const byKey = new Map();
  for (const file of filesOf(tree)) {
    const found = functionsOf(file).map((one) => ({ ...one, path: file.path }));
    functions.set(file.path, found);
    for (const one of found) byKey.set(one.key, [...(byKey.get(one.key) ?? []), one]);
  }
  return { tree, functions, byKey };
}

const isForAnotherPlatform = (path, other) =>
  path !== other && path.replace(PLATFORM, '') === other.replace(PLATFORM, '');

export default {
  rule: '.agents/rules/readable-code.md#Reuse',
  fix: 'Keep one of them, exported where both files can import it, and import it in the other: in the module if both are in it, in `packages/shared` or `packages/backend/core` if they are not. `packages/shared/src/json/index.ts` is how an answer from outside is read. If they are two rules that only look alike today, say above each of the two how they may part: `// allow(repeated-function): <why>`.',
  excusable: true,
  reads: (path) => isProduction(path) && packageOf(path) !== '',
  prepare: copiesByKey,
  file(file) {
    const { tree, functions, byKey } = file.facts;
    for (const { name, line, key, isExported } of functions.get(file.path) ?? []) {
      const others = byKey
        .get(key)
        .filter((other) => other.path !== file.path || other.line !== line)
        .filter((other) => !isForAnotherPlatform(file.path, other.path))
        .filter((other) => canShare(tree, other.path, file.path));
      if (others.length === 0) continue;
      const isTheOriginal =
        isExported &&
        others.every(
          (other) =>
            canImport(tree, other.path, file) &&
            !(other.isExported && canImport(tree, file.path, other)),
        );
      if (isTheOriginal) continue;
      const near = others.find((other) => homeOf(other.path) === homeOf(file.path)) ?? others[0];
      file.hit(line, `\`${name}\` is \`${near.name}\` of ${near.path} again`);
    }
  },
};
