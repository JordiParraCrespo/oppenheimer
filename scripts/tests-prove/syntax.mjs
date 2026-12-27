import ts from 'typescript';

/** What the breaks ask about a piece of TypeScript, from its syntax alone. */

const LOGICAL = [ts.SyntaxKind.AmpersandAmpersandToken, ts.SyntaxKind.BarBarToken];
const SCHEMA_CHECKS = new Set(
  `max min length refine superRefine regex int positive nonnegative nonempty gt gte lt lte
   multipleOf trim email url uuid datetime startsWith endsWith`.split(/\s+/),
);

export const unwrapped = (node) => {
  let inner = node;
  while (
    ts.isParenthesizedExpression(inner) ||
    ts.isAsExpression(inner) ||
    ts.isSatisfiesExpression(inner) ||
    ts.isNonNullExpression(inner) ||
    ts.isAwaitExpression(inner)
  ) {
    inner = inner.expression;
  }
  return inner;
};

export const operatorOf = (node) =>
  ts.isBinaryExpression(node) ? node.operatorToken.kind : undefined;
export const isAssignment = (node) =>
  operatorOf(node) >= ts.SyntaxKind.FirstAssignment &&
  operatorOf(node) <= ts.SyntaxKind.LastAssignment;
export const isLogical = (node) => LOGICAL.includes(operatorOf(node));
export const isNullish = (node) =>
  node.kind === ts.SyntaxKind.NullKeyword || (ts.isIdentifier(node) && node.text === 'undefined');

/** The name a method call ends in: `max` for `z.string().max(3)`. */
export const stepOf = (node) =>
  ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)
    ? node.expression.name.text
    : undefined;

function chainRoot(node) {
  let root = node;
  while (ts.isCallExpression(root) || ts.isPropertyAccessExpression(root)) root = root.expression;
  return root;
}

export function isSchema(node) {
  const root = chainRoot(unwrapped(node));
  return ts.isIdentifier(root) && (root.text === 'z' || /Schema$/.test(root.text));
}

/** `.max(3)` on a schema. `z.uuid()` is not one: it is the schema itself. */
export function isSchemaCheck(node) {
  if (!SCHEMA_CHECKS.has(stepOf(node)) || !isSchema(node)) return false;
  const checked = node.expression.expression;
  return ts.isCallExpression(checked) || (ts.isIdentifier(checked) && checked.text !== 'z');
}

export const isFunction = (node) => ts.isFunctionLike(node) && !ts.isTypeNode(node);

/** `new Run({ props: { seenAt: null } })`: an empty field left out of something new is still empty. */
export function isCreated(object) {
  let up = object.parent;
  while (ts.isPropertyAssignment(up) || ts.isObjectLiteralExpression(up)) up = up.parent;
  return ts.isNewExpression(up);
}

/** Runs once, when its module loads: no spec can be told apart by having run it. */
export function runsAtLoad(node) {
  for (let up = node.parent; up; up = up.parent) {
    if (isFunction(up)) return false;
    if (
      ts.isPropertyDeclaration(up) &&
      !up.modifiers?.some((m) => m.kind === ts.SyntaxKind.StaticKeyword)
    )
      return false;
  }
  return true;
}

export function leavesEarly(statement) {
  const last = ts.isBlock(statement) ? statement.statements.at(-1) : statement;
  return (
    last !== undefined &&
    (ts.isThrowStatement(last) ||
      ts.isReturnStatement(last) ||
      ts.isContinueStatement(last) ||
      ts.isBreakStatement(last))
  );
}

/** Whether `node` is the whole test of an `if` or a `?:`, whose breaks are its own. */
export function isTest(node) {
  let { parent } = node;
  let child = node;
  while (ts.isParenthesizedExpression(parent)) {
    child = parent;
    parent = parent.parent;
  }
  return (
    (ts.isIfStatement(parent) && parent.expression === child) ||
    (ts.isConditionalExpression(parent) && parent.condition === child) ||
    ts.isWhileStatement(parent) ||
    ts.isDoStatement(parent) ||
    ts.isForStatement(parent) ||
    isLogical(parent) ||
    ts.isPrefixUnaryExpression(parent)
  );
}
