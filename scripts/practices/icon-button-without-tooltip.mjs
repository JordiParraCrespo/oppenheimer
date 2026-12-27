/**
 * An icon alone is a guess. Its `aria-label` tells a screen reader what the
 * button does; whoever points at it is told only by a tooltip.
 */
import ts from 'typescript';
import { isProduction } from './support/paths.mjs';
import { propertyOf } from './support/statements.mjs';

/** What is drawn with the web design system. A phone has no pointer to rest on a button. */
const WEB = /^(apps\/(web|extension)|packages\/frontend\/(web|design-system\/web))\/src\/.*\.tsx$/;

const attributeOf = ({ attributes }, name) => propertyOf(attributes, name);

function isIconOnly(button) {
  const size = attributeOf(button, 'size')?.initializer?.text;
  return button.tagName.getText() === 'IconButton' || size?.startsWith('icon');
}

/** Whether it only holds a place while the page loads: `disabled` for good, or in an `inert` box. */
function isPlaceholder(button) {
  const disabled = attributeOf(button, 'disabled');
  const box = ts.findAncestor(
    button,
    (around) => ts.isJsxElement(around) && attributeOf(around.openingElement, 'inert'),
  );
  return (disabled && !disabled.initializer) || box !== undefined;
}

/** The part a button is the `render` of: `<MenuTrigger render={<IconButton />}>` draws one button. */
function partAround(button) {
  const element = ts.isJsxOpeningElement(button) ? button.parent : button;
  const given = element.parent.parent;
  return ts.isJsxAttribute(given) && given.name.text === 'render' ? given.parent.parent : null;
}

function hasTooltip(button) {
  if (button.tagName.getText() === 'TooltipTrigger' || attributeOf(button, 'title')) return true;
  const part = partAround(button);
  return part !== null && hasTooltip(part);
}

/** Whether a screen reader has a word for the button: its tooltip is only shown. */
function hasName(button) {
  const names = ['aria-label', 'aria-labelledby', 'title'];
  if (names.some((name) => attributeOf(button, name))) return true;
  const element = ts.isJsxOpeningElement(button) ? button.parent : button;
  const part = partAround(button);
  return element.getText().includes('sr-only') || (part !== null && hasName(part));
}

/** `const button = <IconButton />`, which a `TooltipTrigger` further down is handed. */
function isHandedToTooltip(button, file) {
  const name = ts.findAncestor(button, ts.isVariableDeclaration)?.name.getText();
  return file.text.includes(`<TooltipTrigger render={${name}}`);
}

function hitUntold(node, file) {
  if (!isIconOnly(node) || isPlaceholder(node)) return;
  // What the caller passes on may be the title.
  if (node.attributes.properties.some(ts.isJsxSpreadAttribute)) return;
  if (!hasTooltip(node) && !isHandedToTooltip(node, file))
    file.hit(node, 'an icon-only button with no tooltip');
  else if (!hasName(node)) file.hit(node, 'an icon-only button with no `aria-label`');
}

export default {
  rule: '.agents/rules/interface-design.md#Keyboard and assistive technology are a way in, not an add-on',
  fix: 'Give it a `title` with the words of its `aria-label`, the way apps/web/src/features/inbox/components/inbox-selection-bar.tsx does.',
  reads: (path) => isProduction(path) && WEB.test(path),
  on: { JsxOpeningElement: hitUntold, JsxSelfClosingElement: hitUntold },
};
