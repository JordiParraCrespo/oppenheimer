/**
 * A button, a field, a table or an alert drawn from a bare element in the
 * console, where the design system or the kit ships it. The bare one misses
 * what the shipped one settles once: its height, its states, its focus.
 */
import ts from 'typescript';
import { isProduction } from '../support/paths.mjs';
import { propertyOf } from '../support/statements.mjs';

const CONSOLE = /^apps\/web\/src\/.*\.tsx$/;

/** What to draw instead of each element, and of any element given the role. */
const INSTEAD = {
  button: 'Button, IconButton or Link',
  input: 'Input',
  select: 'ChipSelect',
  textarea: 'Textarea',
  table: 'FigureTable',
  dialog: 'Dialog',
  tab: 'PillTabs',
  alert: 'ErrorAlert',
  switch: 'Switch',
  checkbox: 'Checkbox',
  radio: 'RadioGroup',
  combobox: 'ChipSelect',
  listbox: 'ChipSelect',
};

/** The one part of the design system that dresses a bare button written inside it. */
const DRESSES_A_BUTTON = 'SidebarEmptyRow';

const attribute = ({ attributes }, name) => propertyOf(attributes, name)?.initializer?.text;

/** `<Link render={<button type="button" />}>` is a Link: the element only says what it is made of. */
function isMaterial({ parent }) {
  const given = ts.isJsxExpression(parent) ? parent.parent : parent;
  return given.name?.getText() === 'render';
}

function isDressed(node) {
  const dresser = ts.findAncestor(
    node,
    (around) => around.openingElement?.tagName.getText() === DRESSES_A_BUTTON,
  );
  return dresser !== undefined;
}

function hitBare(node, file) {
  const tag = node.tagName.getText();
  const role = attribute(node, 'role');
  const control = [role, tag].find((name) => name && name in INSTEAD);
  const isElement = /^[a-z]+$/.test(tag);
  // The browser's file picker has no look of its own: a button of ours opens it.
  if (!isElement || !control || attribute(node, 'type') === 'file') return;
  if (isMaterial(node) || isDressed(node)) return;
  const written = control === role ? `role="${role}"` : `<${tag}>`;
  file.hit(node, `a bare \`${written}\`: use ${INSTEAD[control]}`);
}

export default {
  rule: '.agents/rules/frontend-ui.md#Reach for the design system before writing markup',
  fix: 'Draw it with the design system, whose exports are packages/frontend/design-system/web/src/index.ts. An action that reads as text is a `Link` made of a button, `<Link render={<button type="button" />} onClick={…}>`, as in apps/web/src/bots/screens/bot-computer/bot-computer-contents/bot-computer-file-row.tsx.',
  reads: (path) => isProduction(path) && CONSOLE.test(path),
  on: { JsxOpeningElement: hitBare, JsxSelfClosingElement: hitBare },
};
