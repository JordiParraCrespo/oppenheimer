/** A number that decides something, how much, how long or how often, written where it is used without a name. */
import ts from 'typescript';
import { comparesSize } from './support/comparisons.mjs';
import { isProduction } from './support/paths.mjs';

const SIZE = /(\.(length|size|byteLength)|attempts?|retries|bytes|chars)$/i;
const CUT = /^(cut|truncate|bounded|clip|shorten|excerpt)$/;
const SLICE = /^(slice|substring|substr)$/;
const WAIT = /^(setTimeout|setInterval|sleep|delay|timeout|useNow|useDebounced\w+)$/;
const MOVE = /^(add|subtract|plus|minus|compareTo)$/;
const SAYS_NOTHING = /^(number|value|limit|max|min|size|count|threshold)$/i;
const SPELLS_IT_OUT =
  /^(TWO|THREE|FOUR|FIVE|SIX|SEVEN|EIGHT|NINE|TEN|TWELVE|FIFTEEN|TWENTY|THIRTY|SIXTY|NINETY|HUNDRED)_/;

/** Up to four is the shape of a thing, not a choice: the parts of a version, the letters of a magic number. */
const SHAPE_MAX = 4;
/** Where a size is written in kilobytes, and a count as `1.2k`. */
const THOUSANDS = [1_000, 1_024];
/** A digest, a commit or a date is cut at 32 characters at most: what is cut later is somebody's text. */
const DIGEST_MAX_CHARS = 32;
/** Anything shorter waits for a frame or a turn of the event loop. */
const WAIT_MIN_MS = 100;

const nameOf = (call) => (call.expression.name ?? call.expression).getText();

function isSizeLimit(node, number) {
  const { parent } = node;
  if (!comparesSize(parent)) return false;
  const measured = parent.left === node ? parent.right : parent.left;
  return SIZE.test(measured.getText()) && number > SHAPE_MAX && !THOUSANDS.includes(number);
}

function isLimitOrWait(node, number) {
  if (!ts.isCallExpression(node.parent)) return false;
  const name = nameOf(node.parent);
  if (SLICE.test(name)) return node.parent.arguments[1] === node && number > DIGEST_MAX_CHARS;
  return (CUT.test(name) && number > 1) || (WAIT.test(name) && number >= WAIT_MIN_MS);
}

/** The length of time a number is part of, `Duration.days(7).toSeconds()`, or the number itself. */
function wholeOf(node) {
  const { parent } = node;
  if (!ts.isCallExpression(parent) || !/^Duration\./.test(parent.getText())) return node;
  return ts.isPropertyAccessExpression(parent.parent) ? parent.parent.parent : parent;
}

/** `at.add(Duration.days(7))`, `Duration.days(7).toSeconds() + slack`. */
function isNamelessLength(node, number) {
  const length = wholeOf(node);
  if (length === node || number <= 1) return false;
  const { parent } = length;
  return (
    ts.isBinaryExpression(parent) || (ts.isCallExpression(parent) && MOVE.test(nameOf(parent)))
  );
}

/** `const LIMIT = 20`, `const SEVEN_DAYS = Duration.days(7)`: a name that does not say of what. */
function isPointlesslyNamed(node, number) {
  const { parent } = wholeOf(node);
  if (number <= 1 || !ts.isVariableDeclaration(parent)) return false;
  const isConstant = parent.parent.flags & ts.NodeFlags.Const;
  const name = parent.name.getText();
  return Boolean(isConstant) && (SAYS_NOTHING.test(name) || SPELLS_IT_OUT.test(name));
}

const CHECKS = [isSizeLimit, isLimitOrWait, isNamelessLength, isPointlesslyNamed];

export default {
  rule: '.agents/rules/readable-code.md#Values',
  fix: 'Give it a name that says what it limits and its unit (`PROMPT_PREVIEW_CHARS = 300`), beside its owner: a product rule in its domain policy, what a deployment tunes in config, how long the console waits or how often it ticks in `CORE_CONFIG` or `CONSUMER_CONFIG`.',
  excusable: true,
  reads: (path) => isProduction(path) && /^(apps|packages)\//.test(path),
  on: {
    NumericLiteral(node, file) {
      const number = Number(node.text);
      if (!CHECKS.some((check) => check(node, number))) return;
      file.hit(node, `${node.getText()} has no name: ${file.textOf(node.parent)}`);
    },
  },
};
