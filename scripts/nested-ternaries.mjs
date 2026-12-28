/**
 * A ternary whose condition or branch is another ternary, with or without
 * parentheses around it: the reader keeps every earlier test in mind to know
 * which value the last one gives. Early returns in a named function, or a
 * record keyed by the state, say the same thing one case at a time. A ternary
 * inside a branch's own markup, or in an argument of a call, stands alone and
 * is not one.
 *
 * What was there when the rule landed is `nested-ternary-debt.json`, by file.
 * Used by `check-frontend-structure.mjs`.
 */
import ts from 'typescript';

/** The line of every ternary nested in another, in a source file named `name`. */
export function nestedTernaryLines(source, name) {
  const file = ts.createSourceFile(
    name,
    source,
    ts.ScriptTarget.Latest,
    true,
    name.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  );
  const lines = [];
  const visit = (node) => {
    if (ts.isConditionalExpression(node)) {
      let parent = node.parent;
      while (ts.isParenthesizedExpression(parent)) parent = parent.parent;
      if (ts.isConditionalExpression(parent)) {
        lines.push(file.getLineAndCharacterOfPosition(node.getStart(file)).line + 1);
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  return lines;
}
