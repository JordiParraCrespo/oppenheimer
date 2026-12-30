/**
 * The comment of something the change starts to use in one more place, or stops
 * using in one: "New session's host chip and the pairing surfaces" says who
 * calls a hook, and nobody who adds a caller opens the hook.
 */
import { posix } from 'node:path';
import { isProduction } from '../../../practices/support/paths.mjs';
import { byComment } from '../by-comment.mjs';
import { codeAbout } from '../code.mjs';

/** One user more of something used all over is no news. */
const SMALLEST_SHARE = 1 / 20;

export default function usedElsewhere({ tree, touched, sentences }) {
  const moves = movesIn(tree, touched);
  if (moves.length === 0) return [];
  const users = usersOf(moves, tree);
  const names = new Set(moves.map(({ name }) => name));
  const comments = sentences.filter(
    ({ path, block }) => block.kind === 'comment' && isProduction(path),
  );
  return byComment(comments, (path) => {
    const lines = tree.read(path).split('\n');
    if (!lines.some((line) => names.has(nameExported(line)))) return () => null;
    return (block) => {
      const code = codeAbout(lines, block);
      const name = code && nameExported(lines[code.declaration]);
      const found = moves.filter((move) => move.name === name && path.startsWith(move.from));
      const all = found.reduce((sum, move) => sum + users.get(move.key), 0);
      if (found.length === 0 || found.length / all < SMALLEST_SHARE) return null;
      return { strength: found.length / all, why: whyOf(found[0]) };
    };
  });
}

const [GAINS, LOSES] = ['is now used in', 'is no longer used in'];
const whyOf = ({ name, verb, user }) => `${name} ${verb} ${user.split('/').at(-1)}`;

/** `{ name, from, key, verb, user }` for each import a file of the change gains or loses. */
function movesIn(tree, touched) {
  return touched.filter(isProduction).flatMap((user) => {
    const [before, now] = [tree.before(user), tree.read(user)].map((text) => importsIn(user, text));
    const gained = [...now].filter(([key]) => !before.has(key));
    const lost = [...before].filter(([key]) => !now.has(key));
    return [
      ...gained.map(([key, imported]) => ({ ...imported, key, user, verb: GAINS })),
      ...lost.map(([key, imported]) => ({ ...imported, key, user, verb: LOSES })),
    ];
  });
}

/** How many files import each thing that moved, the ones that no longer do among them. */
function usersOf(moves, tree) {
  const counts = new Map();
  const add = (key) => counts.set(key, (counts.get(key) ?? 0) + 1);
  for (const { key, verb } of moves) {
    if (!counts.has(key)) counts.set(key, 0);
    if (verb === LOSES) add(key);
  }
  for (const path of tree.list('').filter(isProduction)) {
    for (const key of importsIn(path, tree.read(path)).keys()) if (counts.has(key)) add(key);
  }
  return counts;
}

const IMPORT = /import (?:type )?\{([^}]*)\}\s*from\s*'((?:\.|@\/|@oppenheimer\/)[^']*)'/g;

/** What a file imports from our own code, by name and place: `from` is how the path of its file starts. */
function importsIn(path, text) {
  const imports = new Map();
  for (const [, names, where] of (text ?? '').matchAll(IMPORT)) {
    const from = placeOf(where, path);
    for (const said of names.split(',')) {
      const [, name] = /^\s*(?:type )?(\w+)/.exec(said) ?? [];
      if (name) imports.set(`${name} ${from}`, { name, from });
    }
  }
  return imports;
}

/** `@/` is the console's own source. A package's name does not say which of its files has the name. */
function placeOf(where, importer) {
  if (where.startsWith('@/')) return where.replace('@/', 'apps/web/src/');
  if (where.startsWith('@')) return 'packages/';
  return posix.join(posix.dirname(importer), where).replace(/\.m?js$/, '');
}

const EXPORTED =
  /^export (?:default )?(?:async )?(?:abstract )?(?:function|const|class|interface|type|enum) (\w+)/;
const nameExported = (line) => EXPORTED.exec(line)?.[1];
