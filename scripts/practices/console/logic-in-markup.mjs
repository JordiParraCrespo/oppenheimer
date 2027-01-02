/**
 * Markup reads as what it draws: what it needs is worked out above the
 * `return` and has a name. The ways of working it out in place that are plain
 * to see are a condition of three parts, a condition of two that picks between
 * two values, a list filtered or searched, a line joined from parts chosen
 * there, and a function called on the spot.
 */
import ts from 'typescript';
import { isProduction } from '../support/paths.mjs';

const MARKUP = /^(apps\/web|packages\/frontend\/web)\/src\/.*\.tsx$/;
/** One more part than a condition can have and still be read at a glance. */
const PARTS_THAT_NEED_A_NAME = 3;
/** Drawing an element for each row (`map`) is markup; deciding on the rows is not. */
const DECIDES_ON_ROWS = /^(filter|find|findIndex|findLast|some|every|reduce|sort|toSorted)$/;

const { AmpersandAmpersandToken: AND, BarBarToken: OR, NullKeyword } = ts.SyntaxKind;
const isLogic = (node) =>
  ts.isBinaryExpression(node) && [AND, OR].includes(node.operatorToken.kind);
const isChosenInPlace = (node) => ts.isConditionalExpression(node) || isLogic(node);
const isJsx = (node) =>
  ts.isJsxElement(node) || ts.isJsxSelfClosingElement(node) || ts.isJsxFragment(node);
const isNothing = (node) => node.kind === NullKeyword || /^(undefined|\[\])$/.test(textOf(node));
/** Drawn between two tags, where an attribute takes the condition itself. */
const isChild = ({ parent }) => ts.isJsxExpression(parent) && !ts.isJsxAttribute(parent.parent);
const drawsSomething = (node) =>
  isJsx(node) || Boolean(ts.forEachChild(node, (child) => drawsSomething(child) || undefined));

/** On one line, with the links of a chain closed up. */
function textOf(node) {
  return node
    .getText()
    .replace(/\s+(?=\??\.\w)/g, '')
    .replace(/\s+/g, ' ');
}

/** An expression without the parentheses around it, or the `!` before a whole condition. */
function bare(node) {
  if (ts.isParenthesizedExpression(node)) return bare(node.expression);
  const negated = ts.isPrefixUnaryExpression(node) ? bare(node.operand) : node;
  return isLogic(negated) ? negated : node;
}

/** `soul && !soul.isBlank` asks one thing: the first part only makes the second safe to read. */
const onlyGuards = (part, next) =>
  next !== undefined &&
  textOf(next)
    .replace(/^!/, '')
    .startsWith(`${textOf(part)}.`);

/** The parts a condition joins with `&&` and `||`. */
function partsOf(node) {
  const inner = bare(node);
  if (!isLogic(inner)) return [inner];
  const parts = [...partsOf(inner.left), ...partsOf(inner.right)];
  return parts.filter((part, i) => !onlyGuards(part, parts[i + 1]));
}

/** The conditions of a chain, without what it draws at its end (`open && rows > 0 && <Rows />`). */
function conditionsOf(node) {
  const parts = partsOf(node);
  const last = parts.at(-1);
  const isValue = isJsx(last) || isNothing(last) || ts.isStringLiteralLike(last);
  return isValue || isChild(node) ? parts.slice(0, -1) : parts;
}

/** The list a call chain starts from: `[a, b]` in `[a, b].filter(Boolean).join(' · ')`. */
function chainRoot(node) {
  const isLink = ts.isCallExpression(node) || ts.isPropertyAccessExpression(node);
  return isLink ? chainRoot(node.expression) : node;
}

function workOfACondition(node) {
  const { length } = conditionsOf(node);
  return length < PARTS_THAT_NEED_A_NAME
    ? null
    : `a condition of ${length} parts: \`${textOf(node)}\``;
}

function workOfAChoice({ condition, whenTrue, whenFalse }) {
  const isGuard = [whenTrue, whenFalse].some((arm) => isNothing(bare(arm)) || drawsSomething(arm));
  if (isGuard || partsOf(condition).length !== 2) return null;
  return `two conditions pick between two values: \`${textOf(condition)}\``;
}

function workOfACall(call) {
  const called = bare(call.expression);
  if (ts.isFunctionLike(called)) return 'a function called on the spot';
  if (!ts.isPropertyAccessExpression(called)) return null;
  const method = called.name.text;
  const root = chainRoot(called);
  if (method === 'join' && ts.isArrayLiteralExpression(root) && root.elements.some(isChosenInPlace))
    return 'a line joined from parts chosen in the markup';
  const dropsBlanks = method === 'filter' && call.arguments[0]?.getText() === 'Boolean';
  if (!DECIDES_ON_ROWS.test(method) || dropsBlanks) return null;
  return `\`${textOf(called)}(…)\` goes through a list in the markup`;
}

/** What an expression works out that needed a name, or null when it reads as it stands. */
function workIn(node) {
  if (isLogic(node)) return workOfACondition(node);
  if (ts.isConditionalExpression(node)) return workOfAChoice(node);
  return ts.isCallExpression(node) ? workOfACall(node) : null;
}

/** Hits the outermost work in a piece of markup. A function in it is a handler, or draws a row of its own. */
function hitWork(node, file) {
  const what = workIn(node);
  if (what) return file.hit(node, what);
  if (ts.isJsxExpression(node) || ts.isFunctionLike(node)) return;
  ts.forEachChild(node, (child) => hitWork(child, file));
}

/** What a component returns, and what a `map` draws for each row. An object names what it holds. */
function hitDrawn(node, file) {
  const isMarkup = node && !ts.isBlock(node) && !ts.isObjectLiteralExpression(bare(node));
  if (isMarkup && drawsSomething(node)) hitWork(node, file);
}

export default {
  rule: ".agents/rules/frontend-ui.md#Compose, don't configure",
  fix: "Work it out above the `return` and draw its name, the way `canPair` and `meta` are in apps/web/src/whatsapp/whatsapp-account-row/whatsapp-account-row.tsx. What says something about the data rather than this screen goes in the unit's or the module's lib/, or in the product package.",
  reads: (path) => isProduction(path) && MARKUP.test(path),
  on: {
    JsxExpression: ({ expression }, file) => expression && hitWork(expression, file),
    ReturnStatement: ({ expression }, file) => hitDrawn(expression, file),
    ArrowFunction: ({ body }, file) => hitDrawn(body, file),
  },
};
