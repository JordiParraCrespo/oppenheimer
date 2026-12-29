/**
 * A picture or a frame that has no size until it has loaded. When it lands it
 * pushes what is under it away, and the press goes to something else.
 */
import ts from 'typescript';
import { isProduction } from './support/paths.mjs';
import { propertyOf } from './support/statements.mjs';

const WEB = /^(apps\/(web|extension)|packages\/frontend\/(web|design-system\/web))\/src\/.*\.tsx$/;
const PICTURE = /^(img|iframe|video)$/;

/** The classes that give a box a height before anything is in it. `max-h-80` gives it none. */
const SIZED_BY_CLASS = /(?<![\w-])((size|h|aspect|inset)-(?!auto\b)|flex-1\b|max-h-full\b)/;
const SIZED_BY_STYLE = /\b(height|aspectRatio)\b/;

function hitUnsized(tag, file) {
  if (!PICTURE.test(tag.tagName.getText())) return;
  const { attributes } = tag;
  // The size may come with what the caller passes on.
  if (attributes.properties.some(ts.isJsxSpreadAttribute)) return;
  const said = (name) => propertyOf(attributes, name)?.initializer?.getText() ?? '';
  if (said('width') && said('height')) return;
  if (SIZED_BY_CLASS.test(said('className')) || /\bclassName\b/.test(said('className'))) return;
  if (SIZED_BY_STYLE.test(said('style'))) return;
  file.hit(tag, `\`<${tag.tagName.getText()}>\` has no size until it has loaded`);
}

export default {
  rule: '.agents/rules/interface-design.md#Nothing moves under the pointer',
  fix: 'Give it `width` and `height`, an `aspect-*`, or a box with a height of its own that it fits inside (`size-full object-contain`), as packages/frontend/design-system/web/src/components/chat-image.tsx does.',
  reads: (path) => isProduction(path) && WEB.test(path),
  on: { JsxOpeningElement: hitUnsized, JsxSelfClosingElement: hitUnsized },
};
