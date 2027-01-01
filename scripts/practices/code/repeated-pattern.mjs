/**
 * A long pattern is a rule: what a day, a token or a repository's name looks like, or how a text is
 * escaped. Two files do not write one alike by chance, and `check:duplication` only sees a copy from
 * ten lines up.
 */
import ts from 'typescript';
import { canImport, canShare, filesOf, packageOf, SHARED } from '../support/constants.mjs';
import { isProduction } from '../support/paths.mjs';

/** Below this it is a piece of punctuation (`/\s+/g`, `/^\/|\/$/g`) that any two files may need. */
const LONG_PATTERN_CHARS = 20;

/** A regular expression after what can stand before one: its slashes, its classes and its flags. */
const PATTERN = /[(=,:&|!?[{;\s](\/(?![*/\s])(?:\\.|\[(?:\\.|[^\]\\\n])*\]|[^/\\\n[])+\/[a-z]*)/g;

/** A script that a package runs cannot import what the package is made of. */
const isCompiled = (path) => isProduction(path) && !path.includes('/scripts/');

/** The files each long pattern is in, by its text. */
function patternsOf(tree) {
  const filesWith = new Map();
  for (const { path, text } of filesOf(tree).filter(({ path }) => isCompiled(path))) {
    for (const [, pattern] of text.matchAll(PATTERN)) {
      if (pattern.length < LONG_PATTERN_CHARS) continue;
      filesWith.set(pattern, (filesWith.get(pattern) ?? new Set()).add(path));
    }
  }
  return { tree, filesWith };
}

const isDeclared = (node) => ts.isVariableStatement(node) || ts.isFunctionDeclaration(node);
const holdsMore = (node) =>
  ts.isObjectLiteralExpression(node) || (ts.isBlock(node) && node.statements.length > 1);

/**
 * `export const UUID = /…/`, a schema of the pattern alone or a function of that one line, where each
 * of the others can import it.
 */
function isTheOriginal(node, file, others) {
  const isExported = /^export /.test(ts.findAncestor(node, isDeclared)?.getText());
  if (!isExported || ts.findAncestor(node, holdsMore)) return false;
  return others.every((path) => canImport(file.facts.tree, path, file));
}

export default {
  rule: '.agents/rules/readable-code.md#Reuse',
  fix: 'Name it once where both files can import it, as `packages/shared/src/schemas/scalars.ts` does for a day and an id, and import it in both. If they are two rules that only look alike today, say above each of the two how they may part: `// allow(repeated-pattern): <why>`.',
  excusable: true,
  reads: (path) => isCompiled(path) && packageOf(path) !== '',
  prepare: patternsOf,
  on: {
    RegularExpressionLiteral(node, file) {
      const { tree, filesWith } = file.facts;
      const others = [...(filesWith.get(node.text) ?? [])].filter(
        (path) => path !== file.path && canShare(tree, path, file.path),
      );
      if (others.length === 0 || isTheOriginal(node, file, others)) return;
      const other = others.find((path) => path.startsWith(SHARED)) ?? others[0];
      file.hit(node, `\`${node.text}\`, also in ${other}`);
    },
  },
};
