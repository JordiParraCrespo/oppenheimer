import { FileRule } from '../../../lib/rule-check.mjs';
import { openingTag } from './jsx.mjs';

const GROUND = /\bbg-(?:canvas|background)\b|<EditorPage(?:Body)?\b/;
const SCROLLS = /\boverflow-(?:y-)?auto\b/;
const CONSOLE = 'apps/web/src';
/** Its pages render outside any shell, so they own their ground. */
const OWNS_ITS_GROUND = `${CONSOLE}/public/`;
const DECLARE = "Declare the measure as the route's `staticData.pane` and render only the content.";
const SEE = 'See .agents/rules/frontend-architecture.md';

/** Every string literal in a tag's `className` value, as one class list. */
function classesOf(tag) {
  const at = tag.search(/\bclassName\s*=/);
  if (at === -1) return '';
  let i = tag.indexOf('=', at) + 1;
  while (/\s/.test(tag[i])) i += 1;
  let value;
  if (tag[i] === '"' || tag[i] === "'") value = tag.slice(i, tag.indexOf(tag[i], i + 1) + 1);
  else {
    let depth = 0;
    let j = i;
    for (; j < tag.length; j += 1) {
      if (tag[j] === '{') depth += 1;
      else if (tag[j] === '}' && --depth === 0) break;
    }
    value = tag.slice(i, j + 1);
  }
  return [...value.matchAll(/(["'`])((?:(?!\1).)*)\1/g)].map((m) => m[2]).join(' ');
}

const centred = (classes) => /\bmx?-auto\b/.test(classes) && /\bmax-w-/.test(classes);

/** The text inside the element whose opening tag ends at `from`, up to its closing tag. */
function childrenOf(source, name, from) {
  const tags = new RegExp(`<(/?)${name.replace('.', '\\.')}\\b`, 'g');
  tags.lastIndex = from;
  let depth = 1;
  let match = tags.exec(source);
  while (match !== null) {
    if (match[1]) {
      if (--depth === 0) return source.slice(from, match.index);
    } else if (
      !openingTag(source, match.index + match[0].length)
        .trimEnd()
        .endsWith('/')
    ) {
      depth += 1;
    }
    match = tags.exec(source);
  }
  return source.slice(from);
}

/** An element that scrolls with a centred `max-w-*` column inside it, if the file has one. */
function rebuiltFrame(source) {
  for (const open of source.matchAll(/<([A-Za-z][\w.]*)\b/g)) {
    const tag = openingTag(source, open.index + open[0].length);
    if (!SCROLLS.test(classesOf(tag)) || tag.trimEnd().endsWith('/')) continue;
    const inside = childrenOf(source, open[1], open.index + open[0].length + tag.length + 1);
    for (const child of inside.matchAll(/<([A-Za-z][\w.]*)\b/g)) {
      if (centred(classesOf(openingTag(inside, child.index + child[0].length)))) return true;
    }
  }
  return false;
}

/**
 * The page frame is the shell's. A route declares its measure (`pane` in the
 * kit's `shell/lib/pane.ts`) and the shell paints the ground and draws the
 * frame (the scroll, the measure, the gutter) once. Two shapes put a frame
 * back in a screen, and each is how pages drifted onto two greys at five
 * widths: painting the ground or wrapping itself in `EditorPage`, and
 * rebuilding the frame by hand, an element that scrolls around a centred
 * `max-w-*` column. Classes are read from each element's `className`, every
 * string in it (a `cn(...)` included), with comments stripped first; a
 * tripwire, not a parser.
 *
 * The console alone is read: the phone has no such shell, and what it draws
 * before its tabs are there (the gate, the root layout) paints its own ground.
 */
export class PageFrame extends FileRule {
  files() {
    return this.tree
      .sources(CONSOLE)
      .filter(({ path }) => path.endsWith('.tsx') && !path.startsWith(OWNS_ITS_GROUND));
  }

  *breachesIn({ code }) {
    const [ground] = code.match(GROUND) ?? [];
    if (ground) {
      yield {
        says: `\`${ground}\` — the console's ground and page frame are the shell's. ${DECLARE} ${SEE}`,
      };
    }
    if (rebuiltFrame(code)) {
      yield {
        says: `an element that scrolls around a centred \`max-w-*\` column is the page frame rebuilt. ${DECLARE} ${SEE}`,
      };
    }
  }
}
