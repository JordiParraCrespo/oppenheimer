/**
 * What a read draws while it loads and when it fails are the slots of the kit's
 * `QueryState`. A component that picks its own placeholder from what the read
 * has answered so far draws the ladder by hand, and a rung goes missing: a
 * failed read keeps its skeleton for ever, or draws nothing.
 *
 * The rule leaves two reads to `useQuery`, and both pass: a value that keeps
 * its place with one bar (a count, a name), and the rows of a picker's popup.
 */
import ts from 'typescript';
import { inParentheses } from '../support/casts.mjs';
import { isProduction } from '../support/paths.mjs';

/** A placeholder's own file is not read: it may look in a cache to pick its shape. */
const CONSOLE = /^apps\/web\/src\/(?!.*-skeleton\.tsx$).*\.tsx$/;
const PRODUCT_HOOKS = /^@oppenheimer\/frontend-(core|consumer)\/react$/;
/** What a wait is called by whoever hands it over: a hook of the unit's, a prop, a state. */
const WAITING = /^(is)?(loading|pending|fetching|waiting)$/i;
/** The kit's slot, and the picker that shows its options' states inside its popup. */
const OWNS_ITS_STATES = ['QueryState.Pending', 'ChipSelectPopup'];

const textOf = (node) => node.getText().replace(/\s+/g, ' ');
const isTag = (node) => ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node);
const ownsItsStates = (node) =>
  ts.isJsxElement(node) && OWNS_ITS_STATES.includes(textOf(node.openingElement.tagName));

/** Visits a tree in reading order. A visitor that answers false is taken no further down. */
function walk(node, visit) {
  if (visit(node) === false) return;
  ts.forEachChild(node, (child) => walk(child, visit));
}

function contains(node, test) {
  let found = false;
  walk(node, (inner) => {
    found ||= test(inner);
    return !found;
  });
  return found;
}

/** What a declaration binds, whatever its pattern, as `[field, name]`. */
function bindingsOf(name) {
  if (ts.isIdentifier(name)) return [[null, name.text]];
  return name.elements.filter(ts.isBindingElement).flatMap((element) => {
    const field = textOf(element.propertyName ?? element.name);
    return bindingsOf(element.name).map(([, bound]) => [field, bound]);
  });
}

function productHooks(source) {
  return source.statements
    .filter((node) => ts.isImportDeclaration(node) && PRODUCT_HOOKS.test(node.moduleSpecifier.text))
    .flatMap((node) => node.importClause?.namedBindings?.elements ?? [])
    .map((element) => element.name.text);
}

/**
 * A test for the identifiers that say what a read has answered: its result, its
 * fields and what is worked out from them (`const asking = !drawn && host.isPending`).
 * A write's result never does, nor does a Suspense read's, which has answered,
 * nor a flow's with states of its own, which hands down no `data`.
 */
function answersIn(source) {
  const hooks = productHooks(source);
  const known = new Map();
  const isAnswer = (node) => {
    if (!ts.isIdentifier(node)) return false;
    const { parent } = node;
    const isField = ts.isPropertyAccessExpression(parent) && parent.name === node;
    const holder = isField ? textOf(parent.expression) : node.text;
    return known.get(holder) ?? WAITING.test(node.text);
  };
  const isWritten = ([field, name]) =>
    /^mutate/.test(field) || new RegExp(`\\b${name}\\.mutate`).test(source.text);

  walk(source, (node) => {
    if (!ts.isVariableDeclaration(node) || !node.initializer) return;
    const bindings = bindingsOf(node.name);
    const hook = textOf(node.initializer).match(/^use[A-Z]\w*/)?.[0];
    const isRead = hooks.includes(hook) && bindings.some(([field]) => !field || field === 'data');
    const settled = hook?.startsWith('useSuspense') || bindings.some(isWritten);
    const answers = hook ? isRead : contains(node.initializer, isAnswer);
    if (settled || answers) for (const [, name] of bindings) known.set(name, !settled);
  });
  return isAnswer;
}

/** Whether a tag holds the place of what is to come: a named placeholder, or a box marked busy. */
const isPlaceholder = (tag) =>
  /[a-z]Skeleton$|^LoadingStatus$/.test(textOf(tag.tagName)) ||
  tag.attributes.properties.some((attribute) => textOf(attribute) === 'aria-busy');

/** What a branch draws and nothing else: `return <Spinner />`, or `<Spinner />` between two. */
function onlyThingIn(branch) {
  const [first, ...others] = ts.isBlock(branch) ? branch.statements : [branch];
  const answer = first && ts.isReturnStatement(first) ? first.expression : first;
  return others.length === 0 && answer ? inParentheses(answer) : undefined;
}

const isSpinner = (node) =>
  ts.isJsxSelfClosingElement(node) && /<\w*Spinner\b|\banimate-spin\b/.test(textOf(node));

/** Whether a branch holds the place of what is to come: more than the one bar of a value. */
function drawsPlaceholder(branch) {
  const only = onlyThingIn(branch);
  if (only && isSpinner(only)) return true;
  let bars = 0;
  let found = false;
  walk(branch, (node) => {
    if (found || ownsItsStates(node)) return false;
    if (!isTag(node)) return;
    if (textOf(node.tagName) === 'Skeleton') bars += 1;
    found = bars > 1 || isPlaceholder(node);
  });
  return found;
}

/** The placeholder a component falls through to: `if (data) return <Rows />; return <RowsSkeleton />;`. */
function fallsThroughTo(statement) {
  const beside = statement.parent.statements ?? [];
  const next = beside[beside.indexOf(statement) + 1];
  const answer = next && ts.isReturnStatement(next) && next.expression;
  const drawn = answer && inParentheses(answer);
  const tag = drawn && (ts.isJsxElement(drawn) ? drawn.openingElement : drawn);
  return tag && isTag(tag) && isPlaceholder(tag) ? [drawn] : [];
}

/** A condition and what it decides between, or nothing when the node is not one. */
function choiceAt(node) {
  if (ts.isConditionalExpression(node)) return [node.condition, node.whenTrue, node.whenFalse];
  if (ts.isIfStatement(node)) return [node.expression, node.thenStatement, ...fallsThroughTo(node)];
  const isAnd = node.operatorToken?.kind === ts.SyntaxKind.AmpersandAmpersandToken;
  return isAnd ? [node.left, node.right] : [];
}

/** A `<Suspense>` of the console's own around a read; one around code loaded lazily is not. */
const isOwnBoundary = (node, file) =>
  ts.isJsxAttribute(node) &&
  textOf(node.name) === 'fallback' &&
  !/\blazy\(/.test(file.text) &&
  drawsPlaceholder(node);

export default {
  rule: '.agents/rules/frontend-ui.md#Reach for the design system before writing markup',
  fix: "Read in a component under `QueryState.Data`, through the product package's `useSuspense…` hook, with the placeholder in `QueryState.Pending` and the failure in `QueryState.Error`. Copy apps/web/src/hosts/screens/hosts-settings/host-list.tsx.",
  reads: (path) => isProduction(path) && CONSOLE.test(path),
  file(file) {
    const isAnswer = answersIn(file.source);
    walk(file.source, (node) => {
      if (ownsItsStates(node)) return false;
      if (isOwnBoundary(node, file)) file.hit(node, 'a placeholder in a `<Suspense>` of its own');
      const [condition, ...branches] = choiceAt(node);
      if (!condition || !contains(condition, isAnswer) || !branches.some(drawsPlaceholder)) return;
      file.hit(condition, `a placeholder picked by \`${textOf(condition)}\``);
      return false;
    });
  },
};
