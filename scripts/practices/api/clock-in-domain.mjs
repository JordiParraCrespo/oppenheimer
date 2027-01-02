/** A rule that asks the clock what time it is instead of being told, so no spec can fix the instant. */
import ts from 'typescript';
import { isAsked, isMath } from '../support/clock.mjs';
import { isBackend, isProduction } from '../support/paths.mjs';

const isDomain = (path) => isProduction(path) && path.includes('/domain/');

/** The rules whose instant has a default, by name, each with the place of that argument. */
function rulesWithADefault(tree, parse) {
  const rules = new Map();
  const visit = (node) => {
    if (ts.isParameter(node) && node.initializer && isAsked(node.initializer))
      rules.set(node.parent.name?.getText(), node.parent.parameters.indexOf(node));
    ts.forEachChild(node, visit);
  };
  for (const path of tree.list('apps/api/src/').filter(isDomain)) {
    const text = tree.read(path);
    if (text.includes('= new Date()')) visit(parse(path, text));
  }
  return rules;
}

function findingAt(node, file) {
  if (isDomain(file.path) && isAsked(node)) {
    const { parent } = node;
    const hasOther = ts.isParameter(parent) || isMath(parent, ts.SyntaxKind.QuestionQuestionToken);
    return hasOther ? 'a caller may leave the instant out' : 'the rule reads the clock itself';
  }
  if (!ts.isCallExpression(node)) return null;
  const name = (node.expression.name ?? node.expression).getText();
  const isLeftOut = node.arguments.length <= file.facts.get(name);
  return isLeftOut ? `${name} is called without its instant, so it reads the clock` : null;
}

export default {
  rule: '.agents/rules/nestjs-architecture.md#Domain layer',
  fix: 'Make the instant a required argument, `isExpired(now: Date)`, and let the handler or the processor read its injected `Clock` once and pass it.',
  excusable: true,
  reads: (path) => isBackend(path) && isProduction(path),
  prepare: (tree, { parse }) => rulesWithADefault(tree, parse),
  file(file) {
    (function walk(node) {
      const finding = findingAt(node, file);
      if (finding) file.hit(node, finding);
      ts.forEachChild(node, walk);
    })(file.source);
  },
};
