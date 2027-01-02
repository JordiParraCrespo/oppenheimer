/**
 * A refusal a handler decides by itself is a second copy of a rule the entity
 * holds, or the only one: no test of the domain covers it, and the next command
 * over the same row refuses something else.
 */
import ts from 'typescript';
import { comparesSameness, comparesSize } from '../support/comparisons.mjs';
import { isApi, isProduction } from '../support/paths.mjs';
import { namesIn, nodesUnder, spelledOut } from '../support/statements.mjs';

const STATE_FIELD = /^(status|state)$/;
/** What `Promise.allSettled` answers, which is no state of ours. */
const SETTLED = new Set(['fulfilled', 'rejected']);
/** `IMAGE_MAX_BYTES`, `CHARS_PER_TURN`, and the same handed in: `limits.maxDepth`, `project.budget`. */
const LIMIT =
  /(^|_)(MAX|MIN|LIMIT|CAP|PER)(_|$)|^(max|min)[A-Z]|(^l|L)imit$|(^b|B)udget$|(^q|Q)uota$/;
/** Stored rows, read here. How many there may be is `count-then-insert`'s to say. */
const READS_ROWS = /\bthis\.\w+\.(count|find)\w*\(/;

/** The domain holds the rule, a mapper is its own practice, and an adapter speaks a vendor's states. */
const HOLDS_ITS_OWN = /\/(domain|config|database|infrastructure)\/|\.mapper\.ts$/;
const isRead = (path) => !HOLDS_ITS_OWN.test(path) || path.endsWith('.processor.ts');

const isStateField = (node) =>
  ts.isPropertyAccessExpression(node) && STATE_FIELD.test(node.name.text);

/** `run.status !== 'pending'`, or `OPEN.has(run.status)`. */
function comparesState(node) {
  if (ts.isCallExpression(node)) {
    const asked = ts.isPropertyAccessExpression(node.expression) && node.expression.name.text;
    return (asked === 'has' || asked === 'includes') && node.arguments.some(isStateField);
  }
  if (!comparesSameness(node)) return false;
  const { left, right } = node;
  return isStateField(left) && ts.isStringLiteralLike(right) && !SETTLED.has(right.text);
}

/** `image.size > IMAGE_MAX_BYTES`. What a model typed (`input.limit`) is held to its own bounds. */
function comparesValue(node, names) {
  if (!comparesSize(node)) return false;
  if (/^input\b/.test(node.left.getText())) return false;
  if (!nodesUnder(node, ts.isIdentifier).some(({ text }) => LIMIT.test(text))) return false;
  return !spelledOut(node, names).some((part) => READS_ROWS.test(part.getText()));
}

function isRefusal({ thenStatement }) {
  const statements = ts.isBlock(thenStatement) ? thenStatement.statements : [thenStatement];
  return statements.some(ts.isThrowStatement);
}

/** The comparison that decides, in the condition or behind a name in it: `const isLong = a > MAX`. */
function decidedBy({ expression }, names) {
  const parts = spelledOut(expression, names)
    .filter((part) => part === expression || ts.isBinaryExpression(part))
    .flatMap((part) => nodesUnder(part, () => true));
  return parts.find(comparesState) ?? parts.find((part) => comparesValue(part, names));
}

export default {
  rule: '.agents/rules/nestjs-architecture.md#Domain layer',
  fix: 'Name the rule in `domain/` and ask it here: a getter on the entity for its state (`session.isResolved`), a function in a `*.policy.ts` for one value and its bound, or for what a host or a vendor just answered. A limit on how many rows there may be does not go there: the insert counts them in its own transaction, under a lock, because two requests that ask beforehand both get in.',
  reads: (path) => isApi(path) && isProduction(path) && isRead(path),
  file(file) {
    const names = namesIn(file.source);
    for (const refusal of nodesUnder(file.source, ts.isIfStatement).filter(isRefusal)) {
      const decided = decidedBy(refusal, names);
      if (decided) file.hit(refusal, `a refusal decided here: ${file.textOf(decided)}`);
    }
  },
};
