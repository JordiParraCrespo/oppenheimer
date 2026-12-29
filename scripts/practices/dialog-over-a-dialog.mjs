/**
 * A dialog that opens over another one: two scrims and two crosses, and what was
 * typed underneath looks lost. One that a part of the dialog opens stands in the
 * part's own file, where only a reviewer finds it.
 */
import ts from 'typescript';
import { isProduction } from './support/paths.mjs';
import { propertyOf } from './support/statements.mjs';

const CONSOLE = /^(apps\/web|packages\/frontend\/web)\/src\/.*\.tsx$/;

const nameOf = (tag) => tag.tagName.getText();
const elementOf = (tag) => (ts.isJsxOpeningElement(tag) ? tag.parent : tag);
const tagOf = (element) => element.openingElement ?? element;
const isElement = (node) => ts.isJsxElement(node) || ts.isJsxSelfClosingElement(node);
const isDialog = (node) => isElement(node) && nameOf(tagOf(node)).endsWith('Dialog');
const holdsWhatADialogDraws = (node) =>
  isDialog(node) || (ts.isJsxElement(node) && nameOf(tagOf(node)) === 'DialogContent');

function find(node, test) {
  const found = test(node) ? [node] : [];
  ts.forEachChild(node, (child) => {
    found.push(...find(child, test));
  });
  return found;
}

/** Everything drawn together with an element. */
function wholeOf(element) {
  let whole = element;
  for (let node = element; node; node = node.parent) {
    if (isElement(node) || ts.isJsxFragment(node)) whole = node;
  }
  return whole;
}

/** The names that say whether a dialog is open: in its `open`, and in each condition it is drawn under. */
function statesOf(dialog) {
  const conditions = [propertyOf(tagOf(dialog).attributes, 'open')?.initializer];
  for (let node = dialog; node.parent; node = node.parent) {
    const { parent } = node;
    if (ts.isConditionalExpression(parent)) conditions.push(parent.condition);
    if (ts.isBinaryExpression(parent)) conditions.push(parent.left);
  }
  return conditions
    .filter(Boolean)
    .flatMap((condition) => find(condition, ts.isIdentifier))
    .map(({ text }) => text);
}

/** Where the setter of one of `states` stands in a piece of code: called, or handed on. */
function settersIn(node, states) {
  const names = states.map((state) => `set${state[0].toUpperCase()}${state.slice(1)}`);
  return find(node, (inner) => ts.isIdentifier(inner) && names.includes(inner.text));
}

/** Whether a name is called to close something: `onClose()`, `setDeleting(null)`. */
function isClosing(name) {
  const call = name.parent;
  if (!ts.isCallExpression(call) || call.expression !== name) return false;
  return /^(null|false|undefined)?$/.test(call.arguments.map((each) => each.getText()).join());
}

/** Whether what opens the other dialog closes this one with it. */
function closesItself(opener, own) {
  const handler = ts.findAncestor(opener, ts.isJsxAttribute) ?? opener.parent;
  const isOnClose = (node) => ts.isIdentifier(node) && node.text === 'onClose';
  return [...settersIn(handler, own), ...find(handler, isOnClose)].some(isClosing);
}

/** Whether something in `dialog` opens the one that waits for `states`, and `dialog` stays open. */
function opensOver(dialog, states) {
  const own = statesOf(dialog);
  // It makes way for the other: `open={!deleting}`.
  if (states.some((state) => own.includes(state))) return false;
  const openers = settersIn(dialog, states).filter((setter) => !isClosing(setter));
  return openers.some((opener) => !closesItself(opener, own));
}

function hitOver(tag, file) {
  const dialog = elementOf(tag);
  if (!isDialog(dialog)) return;
  const states = statesOf(dialog);
  const under =
    ts.findAncestor(dialog.parent, holdsWhatADialogDraws) ??
    find(wholeOf(dialog), isDialog).find((other) => other !== dialog && opensOver(other, states));
  if (!under) return;
  const [over, below] = [tag, tagOf(under)].map((each) => `\`<${nameOf(each)}>\``);
  file.hit(tag, `${over} opens over ${below}, which stays open`);
}

export default {
  rule: '.agents/rules/interface-design.md#One modal at a time',
  fix: 'Keep a pick or a small addition in the dialog: a popover, chips, a second step. A delete takes the place of the form, which keeps what was typed: `if (deleting) return <DeleteProjectDialog … />`, or `open={!deleting}` with `keepMounted`. Copy apps/web/src/projects/dialogs/project/project-editor/project-editor.tsx.',
  reads: (path) => isProduction(path) && CONSOLE.test(path),
  on: { JsxOpeningElement: hitOver, JsxSelfClosingElement: hitOver },
};
