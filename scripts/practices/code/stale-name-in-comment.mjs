/** A comment that names a class, a function or a file that is nowhere: renamed since, moved, or never there. */
import ts from 'typescript';
import { isCommentLine } from '../../../.agents/hooks/file-kinds.mjs';
import { isGo, isOurs } from '../support/paths.mjs';
import { nodesUnder } from '../support/statements.mjs';

const CODE_FOLDERS = ['apps/', 'packages/', 'scripts/', 'e2e/', 'deploy/', '.agents/'];
const holdsNames = (path) => /\.([cm]?[jt]sx?|go|json|ya?ml|sql|css|sh|toml)$/.test(path);

/** With one of these roles a class is ours for certain. The others a library has too: `AuthGuard`, `FormProvider`. */
const OUR_CLASS =
  /^([A-Z][a-z0-9]+)+(Port|Policy|Entity|Repository|Command|Query|Handler|Resolver|Processor|Factory|Mapper|Adapter|Gateway|Registry|Dto|DomainEvent)$/;
/** So is a file with a role in its name, `seal.util.ts` or `relay/infrastructure/seal.util.ts`, and a Go file. */
const OUR_FILE = /(?<=^|[\s`'"(])[\w@][\w@./-]*\.(go|[a-z-]{2,}\.tsx?)\b/g;

const wordsOf = (text) => text.match(/[A-Za-z_$][\w$]*/g) ?? [];
/** A hump or an underscore inside, which prose has not: `writeConfig`, `bot_turns`. */
const isName = (word) => /[a-z0-9][A-Z]|\w_\w/.test(word);

/** Every word these files say outside their comments. */
function wordsInCode(paths, read) {
  const words = new Set();
  for (const path of paths.filter(holdsNames)) {
    const code = (read(path) ?? '').split('\n').filter((line) => !isCommentLine(line));
    for (const word of wordsOf(code.join('\n'))) words.add(word);
  }
  return words;
}

const GO_WORDS_OF_PROSE =
  /\/\/.*|\/\*[\s\S]*?\*\/|"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'|`[^`]*`/g;

/** What a file gives a name to, or calls by one. A word in a string may be anybody's: `uses WebRTC`. */
function identifiersIn(path, text, parse) {
  if (isGo(path)) return wordsOf(text.replace(GO_WORDS_OF_PROSE, ' '));
  if (!isOurs(path)) return [];
  return nodesUnder(parse(path, text), ts.isIdentifier).map((identifier) => identifier.text);
}

/** The ways to say where a file is: its name, or its path from any folder above it. */
const waysToSay = (path) => path.split('/').map((_, i, parts) => parts.slice(i).join('/'));

function prepare(tree, { parse }) {
  const isCode = (path) => CODE_FOLDERS.some((folder) => path.startsWith(folder));
  const paths = tree.list('').filter(isCode);
  const known = wordsInCode(paths, tree.read);
  // A name leaves with an edit, and with its file.
  const before = [...tree.changed(), ...tree.removed()]
    .filter(isCode)
    .flatMap((path) => identifiersIn(path, tree.before(path) ?? '', parse));
  return {
    known,
    gone: new Set(before.filter((word) => isName(word) && !known.has(word))),
    files: new Set(paths.flatMap(waysToSay)),
  };
}

/** What a line names and is nowhere: anything this branch took out of the code, and what can only be ours. */
function staleNames(line, { known, gone, files }) {
  const linked = [...line.matchAll(/\{@link\s+([\w$]+)/g)].map((link) => link[1]);
  const quoted = [...line.matchAll(/`([^`]+)`/g)].flatMap((quote) => wordsOf(quote[1]));
  const ours = [...linked, ...quoted.filter((word) => OUR_CLASS.test(word))];
  return new Set([
    ...wordsOf(line).filter((word) => gone.has(word)),
    ...ours.filter((word) => !known.has(word)),
    ...(line.match(OUR_FILE) ?? []).filter((file) => !files.has(file)),
  ]);
}

export default {
  rule: '.agents/rules/readable-code.md#Comments',
  fix: 'Name what is there now, or say it in words. Where it is the right name for something that is not ours, as `WebRTC` is, say so in the comment: `allow(stale-name-in-comment): <why>`.',
  excusable: true,
  reads: (path) =>
    /^(apps|packages|e2e)\//.test(path) &&
    !path.includes('/migrations/') &&
    (isOurs(path) || isGo(path)),
  prepare,
  file({ lines, facts, hit }) {
    lines.forEach((line, i) => {
      if (!isCommentLine(line)) return;
      for (const name of staleNames(line, facts)) hit(i + 1, `nothing is called \`${name}\``);
    });
  },
};
