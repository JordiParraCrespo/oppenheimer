/**
 * A picture or a frame that has no size until it has loaded. When it lands it
 * pushes what is under it away, and the press goes to something else.
 */
import ts from 'typescript';
import { attributeOf, constOf, isElement, nameOf, tagOf } from '../support/elements.mjs';
import { isProduction } from '../support/paths.mjs';
import { calledName, propertyOf } from '../support/statements.mjs';

const WEB = /^(apps\/(web|extension)|packages\/frontend\/(web|design-system\/web))\/src\/.*\.tsx$/;
const PICTURE = /^(img|iframe|video)$/;

/** The classes that give a box a height before anything is in it. `max-h-80` gives it none. */
const HAS_HEIGHT =
  /(?<![\w-])((size|h|aspect|inset)-(?!(auto|fit|min|max)\b)|(flex-1|grow|max-h-full)(?![\w-]))/;
/** Nothing is under it to push away, or it is not drawn at all. */
const PUSHES_NOTHING = /(?<![\w:-])(absolute|fixed|hidden|sr-only)(?![\w-])/;
const CUTS_OFF = /(?<![\w:-])overflow-(hidden|clip)(?![\w-])/;
const SIZING_STYLE = /^(height|aspectRatio|position|display)$/;
const JOINS_CLASSES = /^(cn|clsx|cva|twMerge)$/;

/** Each class list that a value can be; undefined for one that comes from elsewhere. */
function classesIn(node) {
  if (!node) return [];
  if (ts.isStringLiteralLike(node)) return [node.text];
  if (ts.isJsxExpression(node) || ts.isParenthesizedExpression(node)) {
    return classesIn(node.expression);
  }
  if (ts.isConditionalExpression(node)) return [node.whenTrue, node.whenFalse].flatMap(classesIn);
  if (ts.isBinaryExpression(node)) return classesIn(node.right);
  if (ts.isCallExpression(node) && JOINS_CLASSES.test(calledName(node))) {
    return node.arguments.flatMap(classesIn);
  }
  if (ts.isIdentifier(node) && node.text !== 'undefined') {
    const value = constOf(node);
    return value ? classesIn(value) : [undefined];
  }
  return ts.isIdentifier(node) || node.kind === ts.SyntaxKind.NullKeyword ? [] : [undefined];
}

const classesOf = (tag) => classesIn(attributeOf(tag, 'className'));

function hasSizeByClass(tag) {
  return classesOf(tag).some(
    (list) => list === undefined || HAS_HEIGHT.test(list) || PUSHES_NOTHING.test(list),
  );
}

/** A style that is made elsewhere may have it. */
function hasSizeByStyle(tag) {
  const style = attributeOf(tag, 'style')?.expression;
  if (!style) return false;
  const object = ts.isIdentifier(style) ? constOf(style) : style;
  if (!object || !ts.isObjectLiteralExpression(object)) return true;
  return object.properties.some(
    (property) => !property.name || SIZING_STYLE.test(property.name.getText()),
  );
}

/** `<div className="aspect-video overflow-hidden"><img className="w-full" /></div>` */
function isInABoxOfItsOwn(tag) {
  const { parent } = ts.isJsxOpeningElement(tag) ? tag.parent : tag;
  if (!isElement(parent)) return false;
  const lists = classesOf(tagOf(parent)).filter(Boolean);
  return [HAS_HEIGHT, CUTS_OFF].every((pattern) => lists.some((list) => pattern.test(list)));
}

function hitUnsized(tag, file) {
  if (!PICTURE.test(nameOf(tag))) return;
  const { properties } = tag.attributes;
  // The size may come with what the caller passes on.
  if (properties.some(ts.isJsxSpreadAttribute)) return;
  const has = (name) => propertyOf(tag.attributes, name) !== undefined;
  if (has('hidden') || (has('width') && has('height'))) return;
  if (hasSizeByClass(tag) || hasSizeByStyle(tag) || isInABoxOfItsOwn(tag)) return;
  file.hit(tag, `\`<${nameOf(tag)}>\` has no size until it has loaded`);
}

export default {
  rule: '.agents/rules/interface-design.md#Nothing moves under the pointer',
  fix: 'Give it `width` and `height`, an `aspect-*`, or a box with a height of its own that it fits inside (`size-full object-contain`), as packages/frontend/design-system/web/src/components/chat-image.tsx does.',
  excusable: true,
  reads: (path) => isProduction(path) && WEB.test(path),
  on: { JsxOpeningElement: hitUnsized, JsxSelfClosingElement: hitUnsized },
};
