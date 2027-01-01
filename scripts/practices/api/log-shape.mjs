/**
 * A log line is found by its fixed message and read by its fields, and prose
 * has neither. An error's own text goes further wrong: it can quote a row, a
 * prompt or a vendor's answer where the wrong people read it.
 */
import ts from 'typescript';
import { withoutCasts } from '../support/casts.mjs';
import { isApi, isBackend, isProduction } from '../support/paths.mjs';
import { nodesUnder, propertyOf } from '../support/statements.mjs';

const LOG_CALL = /logger(\([^)]*\))?\??\.(log|warn|error|debug|verbose|fatal)$/i;
const ERROR = /^(e|err|error|ex|exception|cause|reason)$/;
const ERROR_TEXT = /^(message|stack|detail)$/;
/** What identifies a person, opens an account or is somebody's words. */
const PRIVATE =
  /^(e?mail|emails|emailAddress|recipients?|phone|phoneNumber|displayName|firstName|lastName|headers?|cookies?|authorization|password|secret|token|apiKey|prompt|body|text|content|html|transcript|answer|raw(Body|Response|Answer)?)$/;
/** What a request was asked with. Its query string can hold a token, a code or an address. */
const ASKED_WITH = /\breq(uest)?\.(url|originalUrl|query)$/;
const CONSTANT = /^[A-Z][A-Z0-9_]+$/;
/** A file of record builders, whose fields reach the line as they are. */
const BUILDERS = /-log\.(factory|util)\.ts$/;
/** What a person runs in a terminal, and reads there. */
const COMMAND_LINE = /^apps\/api\/src\/(database\/|generate-openapi\.ts$)/;

/** The last name of what is read: `email` in `user.email`, `error` in `error`. */
function nameOf(node) {
  const read = withoutCasts(node);
  return ts.isPropertyAccessExpression(read) ? read.name.text : (read.text ?? '');
}
const isCallTo = (node, name) => ts.isCallExpression(node) && nameOf(node.expression) === name;

/** A text with values in it, which no search for the message can find. */
function isFilledIn(node) {
  if (ts.isTemplateExpression(node)) {
    return !node.templateSpans.every(({ expression }) => CONSTANT.test(nameOf(expression)));
  }
  const isSum = ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.PlusToken;
  return isSum || isCallTo(node, 'join');
}

/** `console.log(…)` in the API: a line with no fields, no level and no correlation id. */
const isPrinted = (node, file) =>
  /^console\.\w+$/.test(file.textOf(node.expression)) &&
  isApi(file.path) &&
  !COMMAND_LINE.test(file.path);

/** What the constant a name reads was given in the same function, or the name itself. */
function given(node, file) {
  if (!ts.isIdentifier(node)) return node;
  let scope = node.parent;
  while (scope.parent && !ts.isFunctionLike(scope)) scope = scope.parent;
  const isNamed = (n) => ts.isVariableDeclaration(n) && file.textOf(n.name) === node.text;
  return nodesUnder(scope, isNamed)[0]?.initializer ?? node;
}

/** Whether a name is what a `catch` around it, or a promise's `.catch`, was handed. */
function isCaught(name) {
  for (let at = name.parent; at; at = at.parent) {
    const isRejection = ts.isFunctionLike(at) && isCallTo(at.parent, 'catch');
    const handed = ts.isCatchClause(at) ? at.variableDeclaration : isRejection && at.parameters[0];
    if (handed && handed.name.text === name.text) return true;
  }
  return false;
}

/** Whether a name is an argument of the log call or a field of its record, not of a builder's. */
function isLoggedWhole(name) {
  const { parent } = name;
  const isField = ts.isShorthandPropertyAssignment(parent) || parent.initializer === name;
  const call = isField ? parent.parent.parent : parent;
  return ts.isCallExpression(call) && LOG_CALL.test(call.expression.getText());
}

/** `error.message`, `error.stack`, `String(error)`, or the error handed over whole. */
function isRawError(node) {
  if (ts.isPropertyAccessExpression(node)) {
    return ERROR_TEXT.test(node.name.text) && ERROR.test(nameOf(node.expression));
  }
  if (isCallTo(node, 'String')) return ERROR.test(nameOf(node.arguments[0]));
  return ts.isIdentifier(node) && isCaught(node) && isLoggedWhole(node);
}

/** The error's text in what is logged, or in the constant a logged name was given. */
function rawErrorIn(logged, file) {
  const direct = nodesUnder(logged, isRawError);
  const isRead = (n) => ts.isIdentifier(n) && n.parent.name !== n;
  const isShort = (n) => ts.isIdentifier(n) && ts.isShorthandPropertyAssignment(n.parent);
  const texts = nodesUnder(logged, (n) => isRead(n) || isShort(n))
    .map((name) => given(name, file))
    .filter((value) => !ts.isCallExpression(value) || isCallTo(value, 'String'));
  return direct[0] ?? texts.flatMap((text) => nodesUnder(text, isRawError))[0];
}

function hitErrors(at, logged, file) {
  const raw = logged.map((part) => rawErrorIn(part, file)).find(Boolean);
  if (raw) file.hit(at, `an error's own text in a log: ${file.textOf(raw)}`);
}

/** One hit for each field of a record that should not be as it is. */
function hitFields(record, file) {
  for (const field of record.properties) {
    if (ts.isSpreadAssignment(field)) continue;
    const name = field.name.text;
    const value = field.initializer ?? field.name;
    if (name === 'message' && isFilledIn(given(value, file))) {
      file.hit(field, 'a log message with a value in it');
    }
    const isPrivate = PRIVATE.test(name) || PRIVATE.test(nameOf(value));
    if (isPrivate || ASKED_WITH.test(file.textOf(value))) {
      file.hit(field, `something private in a log: ${file.textOf(value)}`);
    }
  }
}

export default {
  rule: 'apps/api/CONTRIBUTING.md#9. Logs and metrics',
  fix: "Log one object: a fixed `message`, a field for each id, and a caught error through `loggedError(error)` or `loggedStack(error)`. Never a person's words, address or credential.",
  excusable: true,
  reads: (path) => isBackend(path) && isProduction(path),
  on: {
    CallExpression(node, file) {
      if (isPrinted(node, file)) file.hit(node, 'a line printed past the logger');
      if (!LOG_CALL.test(file.textOf(node.expression)) || node.arguments.length === 0) return;
      const first = given(node.arguments[0], file);
      if (ts.isStringLiteralLike(first) || isFilledIn(first)) file.hit(node, 'a log line in prose');
      if (ts.isObjectLiteralExpression(first)) hitFields(first, file);
      hitErrors(node, [...node.arguments], file);
    },
    ObjectLiteralExpression(node, file) {
      if (!BUILDERS.test(file.path) || !propertyOf(node, 'message')) return;
      hitFields(node, file);
      hitErrors(node, [node], file);
    },
  },
};
