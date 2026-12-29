/**
 * A button or a link drawn inside another one, as in a row that is a link and
 * has its menu in it. HTML has no such thing: a press on the inner one does
 * both, and a screen reader reads the two as one.
 */
import ts from 'typescript';
import { isProduction } from './support/paths.mjs';
import { propertyOf } from './support/statements.mjs';

/** What a browser draws. On the phone, a press goes to the inner one alone. */
const WEB = /^(apps\/(web|extension)|packages\/frontend\/(web|design-system\/web))\/src\/.*\.tsx$/;
const PRESSED = /^(a|button|input|select|textarea)$|(Button|Link|Trigger|Switch|Checkbox)$/;
const ICONS = /(^lucide-react|\/icons)$/;

const nameOf = (tag) => tag.tagName.getText();
const tagOf = (element) => element.openingElement ?? element;

/** `<TooltipTrigger render={<span />}>` is a span: the part is only what it is made of. */
function takesAPress(tag) {
  const material = propertyOf(tag.attributes, 'render')?.initializer?.expression;
  const isMade = material && (ts.isJsxElement(material) || ts.isJsxSelfClosingElement(material));
  return PRESSED.test(nameOf(isMade ? tagOf(material) : tag));
}

const isRender = (node) => ts.isJsxAttribute(node) && node.name.getText() === 'render';

/** An icon can be called like a part that takes a press: `ExternalLink`. */
const isIcon = (tag, { statements }) =>
  statements
    .filter((node) => ts.isImportDeclaration(node) && ICONS.test(node.moduleSpecifier.text))
    .flatMap(({ importClause }) => importClause.namedBindings.elements)
    .some(({ name }) => name.text === nameOf(tag));

function hitInside(tag, file) {
  if (!takesAPress(tag) || isIcon(tag, file.source)) return;
  let around = (ts.isJsxOpeningElement(tag) ? tag.parent : tag).parent;
  while (around && !isRender(around)) {
    if (ts.isJsxElement(around) && takesAPress(around.openingElement)) {
      file.hit(tag, `\`<${nameOf(tag)}>\` inside \`<${nameOf(around.openingElement)}>\``);
      return;
    }
    around = around.parent;
  }
}

export default {
  rule: '.agents/rules/interface-design.md#A row that opens something is the target',
  fix: 'Draw them side by side, as `SettingsListRow` does in packages/frontend/design-system/web/src/components/settings-group.tsx: the text of the row is a button, or the link that its `render` takes, stretched over the row, and the menu or the switch is its sibling, above it.',
  reads: (path) => isProduction(path) && WEB.test(path),
  on: { JsxOpeningElement: hitInside, JsxSelfClosingElement: hitInside },
};
