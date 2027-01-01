/**
 * Every failure a route can answer with is on its controller: a client learns
 * from the API reference which codes it has to handle, and from nowhere else.
 *
 * What is compared with the controller is what it, its guard and the handlers it
 * sends to raise by name, what a function they call raises whatever it is given, and
 * what the schema of its body or its query refuses.
 * What an entity, a port or an injected class refuses stays a reviewer's.
 */
import { basename } from 'node:path';
import ts from 'typescript';
import { withoutCasts } from '../support/casts.mjs';
import { decoratorCalls } from '../support/decorators.mjs';
import { handlerOf, importedPaths } from '../support/imports.mjs';
import { isProduction } from '../support/paths.mjs';
import { calledName, nodesUnder, propertyOf } from '../support/statements.mjs';

const API = 'apps/api/src';
/** Where `ApiAuthProblemResponses` is, the one documenting decorator from outside the API. */
const GUARD_DECORATOR = 'packages/backend/core/src/decorators/api-problem-response.decorator.ts';
/** The guard that refuses a caller; `OptionalApiAuthGuard` lets one with no credential in. */
const GUARD = /^@UseGuards\([^)]*\bApiAuthGuard\b/;

const NO_WORKSPACE = { status: 400, code: 'TENANT_001' };
const MALFORMED_CURSOR = { status: 400, code: 'GENERIC.ARGUMENT_INVALID' };
const TOO_MANY_REQUESTS = { status: 429, code: 'RATE_001' };
const REFUSED_BY_SCHEMA = { status: 400, code: 'VALIDATION_FAILED' };

/** The entries of a file's catalogs, by the name code gives them: `ProjectErrors.NOT_FOUND`. */
function catalogEntries({ statements }) {
  const catalogs = statements
    .filter(ts.isVariableStatement)
    .flatMap(({ declarationList }) => declarationList.declarations)
    .filter(({ name, initializer }) => name.getText().endsWith('Errors') && initializer);
  return catalogs.flatMap(({ name, initializer }) =>
    propertiesOf(initializer).map((entry) => [
      `${name.getText()}.${entry.name.getText()}`,
      failureIn(entry.initializer),
    ]),
  );
}

/** What an entry answers with. A code that is no plain text is known by what is written there. */
function failureIn(entry) {
  const under = (key) => propertyOf(withoutCasts(entry), key)?.initializer;
  const code = under('code');
  return { status: under('httpStatus')?.getText(), code: code?.text ?? code?.getText() };
}

function propertiesOf(value) {
  const object = withoutCasts(value);
  if (!ts.isObjectLiteralExpression(object)) return [];
  return object.properties.filter(ts.isPropertyAssignment);
}

/** The classes made of those entries, `ProjectNotFoundError`, each with its entry's name. */
function entryClasses(text) {
  const catalog = text.match(/\bnamedCatalogErrors\(\s*'\w+',\s*(\w+)/)?.[1];
  const classes = text.matchAll(/^export const (\w+Error) =\s*\w+\.([A-Z0-9_]+);/gm);
  return [...classes].map(([, name, key]) => [name, `${catalog}.${key}`]);
}

/** What reads a cursor in a policy that refuses one it did not issue. */
function cursorReaders(text) {
  if (!/ArgumentInvalidException|CursorOf\(/.test(text)) return [];
  const names = text.matchAll(/^export (?:const|function) (?!encode)(\w+)/gm);
  return [...names].flatMap(([, name]) => [name, `${name}.decode`]);
}

/** What stands for an entry this check cannot find, so that whoever raises it hears of it. */
const notFound = (entry) => ({ status: 'a failure', code: `\`${entry}\`, which no catalog has` });

/** Every failure of the API, by each name that raises it. */
function readFailures(tree, parse) {
  const failures = new Map([
    ['requireTenant', NO_WORKSPACE],
    ['requireOrganization', NO_WORKSPACE],
    ['Throttle', TOO_MANY_REQUESTS],
  ]);
  const paths = tree.list(API).filter(isProduction);
  for (const path of paths.filter((path) => path.endsWith('.errors.ts'))) {
    const entries = catalogEntries(parse(path, tree.read(path)));
    for (const [name, failure] of entries) failures.set(name, failure);
  }
  const textsOf = (name) => paths.filter((path) => name.test(path)).map(tree.read);
  for (const text of textsOf(/error[\w.-]*\.(factory|util|mapper)\.ts$/)) {
    for (const [name, entry] of entryClasses(text)) {
      failures.set(name, failures.get(entry) ?? notFound(entry));
    }
  }
  for (const text of textsOf(/-cursor\.policy\.ts$/)) {
    for (const name of cursorReaders(text)) failures.set(name, MALFORMED_CURSOR);
  }
  return failures;
}

/** Whether a name is there to be raised: not imported, asked for its `code`, or tested against. */
function isRaised({ parent }) {
  if (ts.isImportSpecifier(parent) || ts.isPropertyAccessExpression(parent)) return false;
  return parent.operatorToken?.kind !== ts.SyntaxKind.InstanceOfKeyword;
}

function raisedIn(root, failures) {
  const isFailure = (node) =>
    (ts.isIdentifier(node) || ts.isPropertyAccessExpression(node)) && failures.has(node.getText());
  return nodesUnder(root, isFailure).filter(isRaised);
}

const wordsOf = (node) => node?.getText().match(/(?<![.\w])\w+/g) ?? [];

/** Whether an `if`, a ternary or a `switch` on a parameter of `callee` decides that it raises. */
function isDecidedByCaller(raise, callee) {
  const given = callee.parameters.flatMap(({ name }) => wordsOf(name));
  for (let node = raise.parent; node !== callee; node = node.parent) {
    const branches = ts.isIfStatement(node) || ts.isSwitchStatement(node);
    const condition = branches ? node.expression : node.condition;
    if (wordsOf(condition).some((word) => given.includes(word))) return true;
  }
  return false;
}

/** What the functions `source` calls from other files raise whatever they are given. */
function raisedByCallees(source, { open, failures }) {
  const paths = importedPaths(source);
  const called = nodesUnder(source, ts.isCallExpression).map(({ expression }) => expression.text);
  const imported = [...new Set(called)].filter((name) => paths.has(name));
  return imported.flatMap((name) => {
    const callee = open(paths.get(name))?.statements.find(
      (statement) => ts.isFunctionDeclaration(statement) && statement.name?.text === name,
    );
    const raised = callee ? raisedIn(callee, failures) : [];
    return raised.filter((raise) => !isDecidedByCaller(raise, callee));
  });
}

/**
 * Whether a parameter is handed a body or a query that a schema has read: all of it, which the
 * global pipe parses (`unparsed-body` asks for the class), or through a pipe of its own.
 */
const isReadBySchema = (parameter) =>
  decoratorCalls(parameter).some(
    (call) =>
      /^(Body|Query)$/.test(calledName(call)) &&
      (call.arguments.length === 0 || /\bZodValidationPipe\b/.test(call.getText())),
  );

/** The commands and queries a controller sends, each with the file of its handler. */
function sentBy(controller, { open }) {
  const paths = importedPaths(controller);
  const sent = nodesUnder(controller, ts.isNewExpression).map((message) => {
    const handler = handlerOf(paths.get(message.expression.getText()));
    return { message, handler: handler && open(handler) };
  });
  return sent.filter(({ handler }) => handler);
}

/** The codes a controller's decorators name: as text, as `ProjectErrors.NOT_FOUND.code`, or by a constant. */
function documentedBy(controller, { open, failures }) {
  const shared = [...importedPaths(controller).values()].filter((path) =>
    path.endsWith('.decorator.ts'),
  );
  if (controller.text.includes('@ApiAuthProblemResponses(')) shared.push(GUARD_DECORATOR);
  const documenting = [
    ...nodesUnder(controller, ts.isDecorator),
    ...shared.map(open).filter(Boolean),
  ];
  const texts = documenting.flatMap((node) => nodesUnder(node, ts.isStringLiteralLike));
  const entries = documenting.flatMap((node) => nodesUnder(node, ts.isPropertyAccessExpression));
  return new Set([
    ...texts.map(({ text }) => text),
    ...entries.map((each) => failures.get(each.expression.getText())?.code ?? each.getText()),
  ]);
}

function placeOf(node) {
  const source = node.getSourceFile();
  const { line } = source.getLineAndCharacterOfPosition(node.getStart());
  return `${basename(source.fileName)}:${line + 1}`;
}

export default {
  rule: 'apps/api/CONTRIBUTING.md#8. Errors',
  fix: 'Add an `@ApiProblemResponse({ status, description, code })` for it to the route; copy `apps/api/src/whatsapp/commands/link-whatsapp/link-whatsapp.http.controller.ts`, or `apps/api/src/tasks/queries/find-task-column/find-task-column.http.controller.ts` for a cursor or a schema that refuses. A 400 that is there already takes the code beside its own. If this route never asks its handler for what fails that way, say so on the line above: `// allow(undocumented-failure): <why>`.',
  excusable: true,
  reads: (path) => path.startsWith(API) && path.endsWith('.http.controller.ts'),

  prepare(tree, { parse }) {
    const opened = new Map();
    const open = (path) => {
      if (!opened.has(path)) {
        const text = tree.read(path);
        opened.set(path, text === null ? null : parse(path, text));
      }
      return opened.get(path);
    };
    return { open, failures: readFailures(tree, parse) };
  },

  file({ source, text, facts, hit }) {
    if (/@ApiExclude(Controller|Endpoint)\(/.test(text)) return;
    const known = documentedBy(source, facts);
    const compare = ({ status, code }, at, cause) => {
      if (known.has(code)) return;
      known.add(code);
      hit(at, `${status} ${code}, ${cause}`);
    };
    const report = (raises, at) => {
      for (const raise of raises) {
        const cause = `raised by ${raise.getText()} (${placeOf(raise)})`;
        compare(facts.failures.get(raise.getText()), at ?? raise, cause);
      }
    };
    const guard = nodesUnder(source, ts.isDecorator).find((node) => GUARD.test(node.getText()));
    if (guard && !text.includes('@ApiAuthProblemResponses(')) {
      hit(guard, 'the 401 and 403 of its guard, which `@ApiAuthProblemResponses()` documents');
    }
    report(raisedIn(source, facts.failures));
    for (const parameter of nodesUnder(source, ts.isParameter).filter(isReadBySchema)) {
      compare(REFUSED_BY_SCHEMA, parameter, `from the schema of \`${parameter.getText()}\``);
    }
    for (const { message, handler } of sentBy(source, facts)) {
      report(raisedIn(handler, facts.failures), message);
      report(raisedByCallees(handler, facts), message);
    }
  },
};
