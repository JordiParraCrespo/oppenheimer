/**
 * A function written again under this name or another: how a key is read out of the settings, what
 * counts as an object in an answer from outside, where a text is cut. One of the two is mended later
 * and the other is not. Most are of one to five lines, and `check:duplication` sees a copy from ten up.
 */
import { posix } from 'node:path';
import { canImport, canShare, filesOf, homeOf, packageOf, SHARED } from '../support/constants.mjs';
import { isProduction } from '../support/paths.mjs';

/** Below this it is one step that any two files may name: `(row) => row.id`, an empty function. */
const LEAST_CHARS = 40;

/** What stands at the top of a file, by its name. Biome starts each at the first column. */
const DECLARES =
  /^(?:export )?(?:default )?(?:async )?(?:function\*?|const|let|class|interface|type|enum) (\w+)/;
const IS_FUNCTION =
  /^(?:async )?function\*? \w+|^const \w+(?:: [^=]+)? = (?:async )?(?:<[^>]*>)?(?:\([\s\S]*?\)(?:: [^=]+)?|\w+) =>/;

const OVERLOADS = /^(?:async )?function/;

/** The first column of a line that goes on with what is above it: an indent, or its closing bracket. */
const GOES_ON = /^\n?[^\S\n]|^\n?[})\]]/;

const IMPORT = /^import (?:type )?([^;]*?) from '([^']+)';/gm;
const OF_SHARED = /^(?:packages|@oppenheimer)\/shared(?:\/|$)/;
const COMMENTS = /\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm;
const OPENS = /^[([{<]$/;
const CLOSES = /^[)\]}>]$/;
/** A bracket, an arrow, whose head closes nothing, or a name that stands where a parameter begins. */
const ITS_BRACKETS = /=>|[([{<]|[)\]}>]|(?<=[(,]\s*)(\w+)/g;

/** What may be a name that the file declares or imports: a word that no dot or quote stands before. */
const NAMES = /(?<![.'\w])[A-Za-z_]\w*/g;
/** The file that one platform reads in place of another has to say the same names again. */
const PLATFORM = /\.(?:ios|android|native|web)(?=\.tsx?$)/;

/** The names a function gives what it is handed, in their order; none of a parameter taken apart in place. */
function parametersOf(text) {
  const alone = text.match(/^(?:async )?(?:const \w+(?:: [^=]+)? = (?:async )?)(\w+) =>/)?.[1];
  if (alone) return [alone];
  const names = [];
  let depth = 0;
  for (const [token, name] of text.slice(Math.max(0, text.indexOf('('))).matchAll(ITS_BRACKETS)) {
    if (OPENS.test(token)) depth += 1;
    else if (CLOSES.test(token)) depth -= 1;
    else if (depth === 1 && name) names.push(name);
    if (depth === 0) break;
  }
  return names;
}

/** A comment, a string, a pattern with its quotes and brackets, a word, or any other sign. */
const IN_CODE =
  /\/\*[\s\S]*?\*\/|\/\/.*|'(?:[^'\\\n]|\\.)*'|"(?:[^"\\\n]|\\.)*"|(?<=(?:=>|[(,=:[!&|?{};])\s*|return )\/(?![/*])(?:[^/\\[\n]|\\.|\[(?:[^\]\\\n]|\\.)*\])+\/|\w+|[\s\S]/y;
/** What a template says up to its end or its next `${`. */
const IN_TEMPLATE = /`|\$\{|(?:\\[\s\S]|(?!\$\{)[^`\\])+/y;

/** A value that JSX is given or says, `size={size}` and `<b>{name}</b>`, whose brace opens no object. */
const JSX_VALUE = /(?:\w=|[^=\s]>\s*)\{$/;
const IS_COMMENT = /^\/[/*]./;

/** Whether the word that `before` ends at names a field, whose name is part of what is answered: `a.id`, `{ id: 1 }`, `{ id }`. */
function isField(before, after, isInBraces) {
  if (/(?<!\.\.)\.$/.test(before)) return true;
  if (!isInBraces) return false;
  if (JSX_VALUE.test(before) && after.startsWith('}')) return false;
  return /^\??:/.test(after) || (/[{,]\s*$/.test(before) && /^\s*[,}]/.test(after));
}

/** Each token of `text` from `from` on: where it ends, whether a template says it, and what is open after it. */
function* tokensOf(text, from = 0) {
  const open = [];
  for (let at = from; at < text.length; ) {
    const isTemplate = open.at(-1) === '`';
    const reads = isTemplate ? IN_TEMPLATE : IN_CODE;
    reads.lastIndex = at;
    const [token] = reads.exec(text);
    at += token.length;
    if (isTemplate ? token === '`' : /^[)\]}]$/.test(token)) open.pop();
    else if (/^(?:\$\{|[([{`])$/.test(token)) open.push(token);
    yield { token, end: at, isTemplate, open };
  }
}

/** `text` with each word that `names` has as it says, but for a field and what a string or a template says. */
function renamed(text, names) {
  let out = '';
  for (const { token, end, isTemplate, open } of tokensOf(text)) {
    if (!isTemplate && IS_COMMENT.test(token)) continue;
    const isWord = !isTemplate && names.has(token);
    out += isWord && !isField(out, text.slice(end), open.at(-1) === '{') ? names.get(token) : token;
  }
  return out;
}

/** A declaration without its comments, its layout, whether it is exported, its own name and its parameters'. */
function shapeOf(declared, name) {
  const text = declared.replace(COMMENTS, '').replace(/^(export )?(default )?/, '');
  const parameters = IS_FUNCTION.test(text) ? parametersOf(text) : [];
  const names = new Map([...parameters.map((one, at) => [one, `$${at}`]), [name, '_']]);
  return renamed(text, names)
    .replace(/\s+/g, '')
    .replace(/,(?=[)\]}])/g, '');
}

/** Where the declaration that starts at `from` ends: at the first line that does not go on with it, outside a template. */
function endOf(text, from) {
  for (const { token, end, open } of tokensOf(text, from)) {
    if (token === '\n' && !open.includes('`') && !GOES_ON.test(text.slice(end))) return end;
  }
  return text.length;
}

/** Each declaration at the top of a file: its name, its first line (from 1) and its text. */
function declarationsOf(text) {
  let start = 0;
  return text.split('\n').flatMap((line, at) => {
    const from = start;
    start += line.length + 1;
    const name = line.match(DECLARES)?.[1];
    return name
      ? [{ name, line: at + 1, text: text.slice(from, endOf(text, from)).trimEnd() }]
      : [];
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
    if (!IS_FUNCTION.test(bare) || (OVERLOADS.test(bare) && !bare.endsWith('}'))) return [];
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

/** Whether the package of `path` lists the one of `other`, and so can import what it exports. */
function dependsOn(tree, path, other) {
  const name = tree.read(`${packageOf(other)}package.json`)?.match(/"name": "([^"]+)"/)?.[1];
  return Boolean(
    name && tree.read(`${packageOf(path)}package.json`)?.includes(`"${name}": "workspace:`),
  );
}

const canReach = (tree, path, one) => canImport(tree, path, one) || dependsOn(tree, path, one.path);

const canMeet = (tree, path, other) =>
  canShare(tree, path, other) || dependsOn(tree, path, other) || dependsOn(tree, other, path);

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
        .filter((other) => canMeet(tree, other.path, file.path));
      if (others.length === 0) continue;
      const isTheOriginal =
        isExported &&
        others.every(
          (other) =>
            canReach(tree, other.path, file) &&
            !(other.isExported && canReach(tree, file.path, other)),
        );
      if (isTheOriginal) continue;
      const near = others.find((other) => homeOf(other.path) === homeOf(file.path)) ?? others[0];
      file.hit(line, `\`${name}\` is \`${near.name}\` of ${near.path} again`);
    }
  },
};
