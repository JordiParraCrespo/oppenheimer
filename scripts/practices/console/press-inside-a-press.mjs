/**
 * A button or a link drawn inside another one, as in a row that is a link and
 * has its menu in it. HTML has no such thing: a press on the inner one does
 * both, and a screen reader reads the two as one.
 */
import ts from 'typescript';
import { attributeOf, isElement, nameOf, tagOf } from '../support/elements.mjs';
import { isProduction } from '../support/paths.mjs';
import { nodesUnder } from '../support/statements.mjs';

/** What a browser draws. On the phone, a press goes to the inner one alone. */
const WEB = /^(apps\/(web|extension)|packages\/frontend\/(web|design-system\/web))\/src\/.*\.tsx$/;
const PRESSED = /^(a|button)$|(Button|Link|Trigger|RowOpen)$/;
/** What takes a press as well, and has none inside it: a field, a switch, what a module calls its menu. */
const CONTROL =
  /^(input|select|textarea)$|(Checkbox|Field|Input|Menu|Picker|Search|Select|Slider|Switch|Toggle)$/;
/** The part around a trigger, which is the one that is drawn. */
const AROUND_A_TRIGGER = /^(Context|Dropdown)Menu$/;
const ICONS = /(^lucide-react|\/icons)$/;

/**
 * What a part is. `<TooltipTrigger render={<span />}>` is a span, and so is one that is given
 * `(props) => <span {...props} />`: the part is only what it is made of.
 */
function madeOf(tag) {
  const render = attributeOf(tag, 'render');
  const [material] = render ? nodesUnder(render, isElement) : [];
  return nameOf(material ? tagOf(material) : tag);
}

const takesAPress = (tag) => PRESSED.test(madeOf(tag));
const isControl = (tag) => CONTROL.test(madeOf(tag)) && !AROUND_A_TRIGGER.test(nameOf(tag));

/** What a part is made of, and what a handler builds for later, is not drawn inside it. */
const isNotInside = (node) =>
  ts.isJsxAttribute(node) && /^(render|on[A-Z]\w*)$/.test(node.name.getText());

/** An icon can be called like a part that takes a press: `ExternalLink`, or `Icons.ExternalLink`. */
const isIcon = (tag, { statements }) =>
  statements
    .filter((node) => ts.isImportDeclaration(node) && ICONS.test(node.moduleSpecifier.text))
    .flatMap((node) => nodesUnder(node, ts.isIdentifier))
    .some(({ text }) => text === nameOf(tag).split('.')[0]);

function hitInside(tag, file) {
  if (!(takesAPress(tag) || isControl(tag)) || isIcon(tag, file.source)) return;
  let around = (ts.isJsxOpeningElement(tag) ? tag.parent : tag).parent;
  while (around && !isNotInside(around)) {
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
  excusable: true,
  reads: (path) => isProduction(path) && WEB.test(path),
  on: { JsxOpeningElement: hitInside, JsxSelfClosingElement: hitInside },
};
