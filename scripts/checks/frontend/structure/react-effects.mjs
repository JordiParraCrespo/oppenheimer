/**
 * Where React's effects may be called: the console's own effects live in a few
 * shared hooks, and everything else derives in render, answers an event or
 * calls one of those. The rule, and which hook answers which need, is "No
 * effects" in `.agents/rules/frontend-architecture.md`.
 *
 * The practice `effect-sets-state` asks here too.
 */
import { createRequire } from 'node:module';
import { FileRule } from '../../../lib/rule-check.mjs';

/** The shared hooks' files. The design system wraps the DOM, so it is not read at all. */
const HOMES = ['packages/frontend/core/src/react/effects.ts'];

/** What the rule covers: the console, and the packages it is made of below it. */
const COVERED = /^(apps\/web|packages\/frontend\/(core|consumer|web))\/src\//;

export const effectsBanned = (name) =>
  COVERED.test(name) && !HOMES.includes(name) && !/\/__tests__\/|\.spec\.tsx?$/.test(name);

const EFFECTS = new Set(['useEffect', 'useLayoutEffect', 'useInsertionEffect']);

/**
 * Whether a source says the name of an effect at all. A call does, through `React.`
 * or a renamed import too, so a file without one needs no parsing.
 */
const namesAnEffect = (source) => [...EFFECTS].some((name) => source.includes(name));

const require = createRequire(import.meta.url);

/** The line of every call to a React effect, through `React.` or a renamed import too. */
export function effectLines(source, name) {
  if (!namesAnEffect(source)) return [];
  // Loaded here: most runs find no such file, and loading it is most of their time.
  const ts = require('typescript');
  const file = ts.createSourceFile(
    name,
    source,
    ts.ScriptTarget.Latest,
    true,
    name.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  );
  const local = new Set(EFFECTS);
  const lines = [];
  const visit = (node) => {
    if (ts.isImportSpecifier(node) && node.propertyName && EFFECTS.has(node.propertyName.text)) {
      local.add(node.name.text);
    }
    if (ts.isCallExpression(node)) {
      const callee = node.expression;
      const called = ts.isPropertyAccessExpression(callee)
        ? EFFECTS.has(callee.name.text)
        : ts.isIdentifier(callee) && local.has(callee.text);
      if (called) lines.push(file.getLineAndCharacterOfPosition(node.getStart(file)).line + 1);
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  return lines;
}

/** Nothing in the console calls one of React's effects, nor do the packages it is made of. */
export class ReactEffects extends FileRule {
  files() {
    return this.tree.allSources.filter(({ path }) => effectsBanned(path));
  }

  *breachesIn({ path, text }) {
    const lines = effectLines(text, path);
    if (lines.length === 0) return;
    yield {
      says: `a call to one of React's effects (line ${lines.join(', ')}) — derive it in render, do it in the event handler, or call a shared hook ("No effects" in .agents/rules/frontend-architecture.md)`,
    };
  }
}
