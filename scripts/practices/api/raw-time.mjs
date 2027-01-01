/** An instant worked out by hand, or a length of time spelled out in numbers, instead of `Time` and `Duration`. */
import { dirname } from 'node:path';
import ts from 'typescript';
import { inParentheses } from '../support/casts.mjs';
import { comparesSize } from '../support/comparisons.mjs';
import { isApi, isBackend, isProduction, isSpec } from '../support/paths.mjs';

const { SyntaxKind } = ts;
const MOVES = [
  SyntaxKind.PlusToken,
  SyntaxKind.MinusToken,
  SyntaxKind.PlusEqualsToken,
  SyntaxKind.MinusEqualsToken,
];
const SCALES = [SyntaxKind.AsteriskToken, SyntaxKind.SlashToken];

const SECOND_MS = 1_000;
const MINUTE_MS = 60_000;
/** An hour, a day and a week, in seconds and in milliseconds. */
const LONG_UNITS = [3_600, 86_400, 604_800].flatMap((seconds) => [seconds, seconds * SECOND_MS]);
const UNIT_NAME = /^(second|minute)s?(_?ms)?$/i;
const LENGTH_NAME = /(ms|seconds?|minutes?|hours?|days?|weeks?|ttl|duration)$/i;
const SETTER = /^set(UTC)?(Date|Hours|Minutes|Seconds|Milliseconds)$/;

const isMath = (node, operators) =>
  ts.isBinaryExpression(node) && operators.includes(node.operatorToken.kind);

/** What a product or a quotient is made of: `[3, HOUR]` of `3 * HOUR`, and `[x]` of any other `x`. */
function factorsOf(node) {
  const inner = inParentheses(node);
  if (!isMath(inner, SCALES)) return [inner];
  return [...factorsOf(inner.left), ...factorsOf(inner.right)];
}

/** The nearest declaration of a name around its use: `now` in `const now = Date.now()`. */
function declarationOf(identifier) {
  for (let scope = identifier.parent; scope; scope = scope.parent) {
    const variables = (scope.statements ?? [])
      .filter(ts.isVariableStatement)
      .flatMap((statement) => [...statement.declarationList.declarations]);
    const declared = [...(scope.parameters ?? []), ...variables].find(
      ({ name }) => name.getText() === identifier.text,
    );
    if (declared) return declared;
  }
  return undefined;
}

/** `Date.now()`, `Date.parse(…)`, `at.getTime()`: an instant as a count of milliseconds. */
function readsAnInstant(node) {
  if (!ts.isCallExpression(node) || !ts.isPropertyAccessExpression(node.expression)) return false;
  const { expression: owner, name } = node.expression;
  if (owner.getText() === 'Date') return ['now', 'parse'].includes(name.text);
  return ['getTime', 'toEpochMilliseconds'].includes(name.text);
}

function isInstant(operand) {
  const node = inParentheses(operand);
  if (isMath(node, [SyntaxKind.QuestionQuestionToken]))
    return isInstant(node.left) || isInstant(node.right);
  if (!ts.isIdentifier(node)) return readsAnInstant(node);
  const given = declarationOf(node)?.initializer;
  return given ? readsAnInstant(inParentheses(given)) : node.text === 'now';
}

const isLength = (node) =>
  factorsOf(node).some((factor) =>
    ts.isNumericLiteral(factor)
      ? Number(factor.text) !== SECOND_MS
      : LENGTH_NAME.test(factor.getText()),
  );

/** `a.at.getTime() - b.at.getTime()`, the same of two things, or what `.sort` is given: which comes first. */
function isOrder(node) {
  const [a, b] = [node.left, node.right].map((side) => side.getText().replace(/^\(?\w+/, ''));
  if (a === b && a.split('.').length > 2) return true;
  const around = ts.findAncestor(node, ts.isFunctionLike)?.parent;
  return around?.expression !== undefined && /\.(sort|toSorted)$/.test(around.expression.getText());
}

/** `now - entry.at < LIMIT_MS`: how old a thing kept in memory is, asked where it is compared. */
const isAgeCheck = ({ parent, left, right }) =>
  comparesSize(parent) && ![left, right].some(isLength);

const movesAnInstant = (node) =>
  isMath(node, MOVES) &&
  [node.left, node.right].some(isInstant) &&
  !isOrder(node) &&
  !isAgeCheck(node);

/** `new Date(midnight + 5 * HOUR)`: moved on its way in, whatever `midnight` was read from. */
function buildsAMovedDate(node) {
  if (!ts.isNewExpression(node) || node.expression.getText() !== 'Date') return false;
  if (node.arguments?.length !== 1) return false;
  const given = inParentheses(node.arguments[0]);
  if (!isMath(given, MOVES) || /['"`]/.test(given.getText())) return movesAnInstant(given);
  return movesAnInstant(given) || [given.left, given.right].some(isLength);
}

/** `at.setDate(at.getDate() + 7)`. A week that starts on Monday, `% 7`, is a calendar's own sum. */
const setsAMovedDate = (node) =>
  ts.isCallExpression(node) &&
  ts.isPropertyAccessExpression(node.expression) &&
  SETTER.test(node.expression.name.text) &&
  node.arguments.some(
    (given) => isMath(inParentheses(given), MOVES) && !given.getText().includes('%'),
  );

/** `5 * 60_000`, `60 * 60`, `days * 86_400_000`: one unit turned into another. */
function convertsUnits(node) {
  if (!isMath(node, SCALES)) return false;
  const numbers = factorsOf(node)
    .filter(ts.isNumericLiteral)
    .map(({ text }) => Number(text));
  if (numbers.some((number) => number === MINUTE_MS || LONG_UNITS.includes(number))) return true;
  const sixties = numbers.filter((number) => number === 60).length;
  return sixties > 1 || (sixties === 1 && numbers.includes(SECOND_MS));
}

/** `TTL_SECONDS = 86_400`, `MINUTE = 60_000`. In a spec, `ttl: 3600` is just the value it picked. */
function isWrittenOut(node, path) {
  if (!ts.isNumericLiteral(node)) return false;
  const number = Number(node.text);
  const name = ts.isVariableDeclaration(node.parent) ? node.parent.name.getText() : null;
  if (LONG_UNITS.includes(number)) return name !== null || !isSpec(path);
  return [SECOND_MS, MINUTE_MS].includes(number) && UNIT_NAME.test(name ?? '');
}

function findingAt(node, path) {
  if (movesAnInstant(node) || buildsAMovedDate(node) || setsAMovedDate(node))
    return 'an instant worked out by hand';
  return convertsUnits(node) || isWrittenOut(node, path) ? 'a length spelled out in numbers' : null;
}

export default {
  rule: 'apps/api/CONTRIBUTING.md#10. Time and money',
  fix: 'Write `Time.fromDate(now).subtract(Duration.days(retentionDays)).toDate()` for an instant and `Duration.hours(1).toSeconds()` for a length (`@oppenheimer/shared/time` in `domain/`, `@oppenheimer/backend-core` elsewhere). How long something took is two `performance.now()` readings.',
  excusable: true,
  reads: (path) => isBackend(path) && (isProduction(path) || isSpec(path)),
  /** The packages that can import `Duration`: the others, `ddd` or `email`, use nothing of ours. */
  prepare: (tree) =>
    tree
      .list('packages/backend/')
      .filter((path) => path.endsWith('/package.json'))
      .filter((path) => tree.read(path).includes('"@oppenheimer/shared"'))
      .map(dirname),
  file(file) {
    if (!isApi(file.path) && !file.facts.some((folder) => file.path.startsWith(`${folder}/`)))
      return;
    (function walk(node) {
      const finding = findingAt(node, file.path);
      if (finding) file.hit(node, `${finding}: ${file.textOf(node)}`);
      else ts.forEachChild(node, walk);
    })(file.source);
  },
};
