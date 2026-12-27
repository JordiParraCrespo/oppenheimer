/**
 * A control that takes its outline away and shows nothing instead, so Tab
 * reaches it unseen. `globals.css` rings whatever has focus; `outline-none`
 * turns that off, and `focus-visible:outline-2` does not turn it on again:
 * Tailwind draws that outline in the style `outline-none` has set to none.
 */
import ts from 'typescript';
import { isProduction } from './support/paths.mjs';
import { calledName, nodesUnder } from './support/statements.mjs';

const STYLED = /^(apps\/web|packages\/frontend\/(web|design-system\/web))\/src\/.*\.tsx?$/;

const REMOVES_THE_OUTLINE = /(^|\s)outline-(none|hidden)(\s|$)/;
const WIDENS_IT = /focus-visible:outline-\d/;
const SHOWS_FOCUS = /focus-visible:(ring-[1-9[]|shadow-|outline-(solid|dashed))/;
/** What is pressed or ticked. A field's box draws the ring, and a dialog or a popup is no control. */
const IS_PRESSED = /(^|\s)(hover|active|data-checked):/;
/** A menu's row, which the arrow keys light. */
const IS_LIT_BY_ITS_MENU = /data-(highlighted|\[selected=true\]):/;

const isClassList = (node) =>
  (ts.isJsxAttribute(node) || ts.isPropertyAssignment(node)) && node.name.getText() === 'className';
const isVariants = (node) => ts.isCallExpression(node) && calledName(node) === 'cva';

/** Every class in the same list: one `className`, or one `cva` with its variants. */
function classesAround(node) {
  const list = ts.findAncestor(node, (outer) => isClassList(outer) || isVariants(outer)) ?? node;
  return nodesUnder(list, ts.isStringLiteralLike)
    .map(({ text }) => text)
    .join(' ');
}

function whatIsLost(node) {
  if (!REMOVES_THE_OUTLINE.test(node.text)) return null;
  const classes = node.text.includes('focus') ? node.text : classesAround(node);
  if (SHOWS_FOCUS.test(classes)) return null;
  if (WIDENS_IT.test(classes))
    return 'its `focus-visible:outline-…` never shows beside `outline-none`';
  const isControl = IS_PRESSED.test(classes) && !IS_LIT_BY_ITS_MENU.test(classes);
  return isControl && !classes.includes('focus') ? 'nothing shows that it has focus' : null;
}

function hitLost(node, file) {
  const what = whatIsLost(node);
  if (what) file.hit(node, what);
}

export default {
  rule: '.agents/rules/client-state.md#Layout holds at every width, and every control has focus',
  fix: 'Leave `outline-none` out: globals.css already rings what has focus. Where that outline does not fit, draw a ring, as packages/frontend/design-system/web/src/components/pill-tabs.tsx does (`focus-visible:ring-2 focus-visible:ring-ring`).',
  reads: (path) => isProduction(path) && STYLED.test(path),
  on: { StringLiteral: hitLost, NoSubstitutionTemplateLiteral: hitLost },
};
