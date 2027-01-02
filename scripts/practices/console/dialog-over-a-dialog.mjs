/**
 * A dialog that opens over another one: two scrims and two crosses, and what was
 * typed underneath looks lost. One that a part of the dialog opens stands in the
 * part's own file, where only a reviewer finds it.
 */
import ts from 'typescript';
import { attributeOf, constOf, isElement, nameOf, tagOf } from '../support/elements.mjs';
import { isProduction } from '../support/paths.mjs';
import { calledName, nodesUnder } from '../support/statements.mjs';

const CONSOLE = /^(apps\/web|packages\/frontend\/web)\/src\/.*\.tsx$/;
/** `onClose()`, `closePreferences()`. */
const CLOSES = /^(on)?(close|dismiss|hide)/i;

const elementOf = (tag) => (ts.isJsxOpeningElement(tag) ? tag.parent : tag);
const isDialog = (node) => isElement(node) && nameOf(tagOf(node)).endsWith('Dialog');
const holdsWhatADialogDraws = (node) =>
  isDialog(node) || (ts.isJsxElement(node) && nameOf(tagOf(node)) === 'DialogContent');

/** Everything drawn together with an element. */
function wholeOf(element) {
  let whole = element;
  for (let node = element; node; node = node.parent) {
    if (isElement(node) || ts.isJsxFragment(node)) whole = node;
  }
  return whole;
}

/** The names in an expression, with those behind each `const` of the file: `isAsking` is `deleting !== null`. */
function namesBehind(expression, names = new Set()) {
  for (const identifier of nodesUnder(expression, ts.isIdentifier)) {
    if (names.has(identifier.text)) continue;
    names.add(identifier.text);
    const value = constOf(identifier);
    if (value) namesBehind(value, names);
  }
  return names;
}

/** The names that say whether a dialog is open: in its `open`, and in each condition it is drawn under. */
function statesOf(dialog) {
  const conditions = [attributeOf(tagOf(dialog), 'open')];
  for (let node = dialog; node.parent; node = node.parent) {
    const { parent } = node;
    if (ts.isConditionalExpression(parent)) conditions.push(parent.condition);
    if (ts.isBinaryExpression(parent)) conditions.push(parent.left);
  }
  const names = new Set();
  for (const condition of conditions.filter(Boolean)) namesBehind(condition, names);
  return names;
}

const SETTER = /^set([A-Z])(\w*)$/;

/** Whether a name sets one of `states`, as `useState` names the two: `setDeleting` of `deleting`. */
function isSetterOf(name, states) {
  const [, first, rest] = SETTER.exec(name) ?? [];
  return first !== undefined && states.has(first.toLowerCase() + rest);
}

const isOff = ({ arguments: given }) =>
  /^(null|false|undefined)?$/.test(given.map((each) => each.getText()).join());

/** Whether a call closes `dialog`: `onClose()`, what its own `onClose` calls, `setEditing(false)`. */
function closes(call, dialog) {
  const name = calledName(call);
  if (name === undefined) return false;
  if (CLOSES.test(name)) return true;
  const ownWay = ['onClose', 'onOpenChange']
    .map((way) => attributeOf(tagOf(dialog), way))
    .filter(Boolean);
  const isOwnWay = ownWay.some((way) =>
    nodesUnder(way, ts.isIdentifier).some((id) => id.text === name),
  );
  return isOff(call) && (name === 'onOpenChange' || isOwnWay || isSetterOf(name, statesOf(dialog)));
}

/**
 * Whether something in `dialog` opens the one that waits for `states` and leaves this
 * one open: its own `open` says nothing of it, and the handler does not close it either.
 */
function opensOver(dialog, states) {
  const own = statesOf(dialog);
  return nodesUnder(dialog, ts.isIdentifier)
    .filter(({ text }) => isSetterOf(text, states) && !isSetterOf(text, own))
    .some((setter) => {
      const isCalled = ts.isCallExpression(setter.parent) && setter.parent.expression === setter;
      if (isCalled && isOff(setter.parent)) return false;
      const handler = ts.findAncestor(setter, ts.isJsxAttribute) ?? setter.parent;
      return !nodesUnder(handler, ts.isCallExpression).some((call) => closes(call, dialog));
    });
}

function hitOver(tag, file) {
  const dialog = elementOf(tag);
  if (!isDialog(dialog)) return;
  const states = statesOf(dialog);
  const under =
    ts.findAncestor(dialog.parent, holdsWhatADialogDraws) ??
    nodesUnder(wholeOf(dialog), isDialog).find(
      (other) => other !== dialog && opensOver(other, states),
    );
  if (!under) return;
  const [over, below] = [tag, tagOf(under)].map((each) => `\`<${nameOf(each)}>\``);
  file.hit(tag, `${over} opens over ${below}, which stays open`);
}

export default {
  rule: '.agents/rules/interface-design.md#One modal at a time',
  fix: 'Keep a pick or a small addition in the dialog: a popover, chips, a second step. A delete takes the place of the form, which keeps what was typed: `if (deleting) return <DeleteProjectDialog … />`, or `open={!deleting}` with `keepMounted`. Copy apps/web/src/projects/dialogs/project/project-editor/project-editor.tsx.',
  excusable: true,
  reads: (path) => isProduction(path) && CONSOLE.test(path),
  on: { JsxOpeningElement: hitOver, JsxSelfClosingElement: hitOver },
};
