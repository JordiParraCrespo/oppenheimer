import { startOf } from './bot-tool-text.policy';
import { PAGE_FIND_MAX, type PageHeading } from './web-page-find.policy';

/** What `web_fetch` reads out of an HTML page. */
export interface HtmlRead {
  title: string | null;
  text: string;
  headings: PageHeading[];
}

/** An HTML page's title, its readable text, and its headings placed in that text. */
export function readHtml(html: string): HtmlRead {
  const text = htmlToText(html);
  return { title: titleOf(html), text, headings: htmlHeadings(html, text) };
}

function titleOf(html: string): string | null {
  const match = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html);
  return match ? decodeEntities(match[1]).replace(/\s+/g, ' ').trim() || null : null;
}

/** `html` with the parts that are never read (scripts, styles, comments) taken out. */
function withoutHidden(html: string): string {
  return html
    .replace(/<(script|style|noscript|svg|template)\b[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ');
}

/** The tags that end a block: each becomes a line break. */
const BLOCK_END = /<(br|\/p|\/div|\/li|\/h[1-6]|\/tr|\/section|\/article)\b[^>]*>/gi;
/** Any other tag, as the text is cut into tags: from a `<` to the next `>`. */
const TAG = /<[^>]+>/g;

/** The readable text of a page: scripts, styles and tags dropped, block breaks kept. */
function htmlToText(html: string): string {
  return decodeEntities(withoutHidden(html).replace(BLOCK_END, '\n').replace(TAG, ' '))
    .replace(/[ \t\f\v]+/g, ' ')
    .replace(/\n\s*\n+/g, '\n\n')
    .trim();
}

const HEADING_OPEN = '\uE000';
const HEADING_CLOSE = '\uE001';

/**
 * The `<h1>`–`<h6>` of a page, each placed where it starts in `text`, the
 * page's text as `htmlToText` made it. The markup is cut into tags again by
 * the same two expressions in the same order, and each tag that opens or
 * closes a heading leaves a marker where `htmlToText` left whitespace; a
 * marker's place is carried over by counting the characters that are not
 * whitespace before it, which is the same count in both. A stray `<` in the
 * page's text that swallows a heading's tag swallows it in both, so that
 * heading is lost, never the ones after it misplaced, and the text the
 * model is shown is left exactly as it was.
 */
function htmlHeadings(html: string, text: string): PageHeading[] {
  const marked = withoutHidden(html.replace(/[\uE000\uE001]/g, '\uE002'))
    .replace(BLOCK_END, (tag) => (/^<\/h[1-6]\b/i.test(tag) ? HEADING_CLOSE : '\n'))
    .replace(TAG, (tag) => (/^<h[1-6]\b/i.test(tag) ? HEADING_OPEN : ' '));
  const found: { solid: number; text: string }[] = [];
  let solid = 0;
  let open: { solid: number; parts: string[] } | null = null;
  for (const piece of marked.split(/([\uE000\uE001])/)) {
    if (piece === HEADING_OPEN) open = { solid, parts: [] };
    else if (piece === HEADING_CLOSE) {
      const words = open?.parts.join(' ').replace(/\s+/g, ' ').trim();
      if (open && words) found.push({ solid: open.solid, text: startOf(words, PAGE_FIND_MAX) });
      open = null;
    } else {
      const decoded = decodeEntities(piece);
      open?.parts.push(decoded);
      solid += decoded.replace(/\s+/g, '').length;
    }
  }
  const headings: PageHeading[] = [];
  let seen = 0;
  let next = 0;
  for (let at = 0; at < text.length && next < found.length; at++) {
    if (/\s/.test(text[at])) continue;
    while (next < found.length && found[next].solid === seen) {
      headings.push({ at, text: found[next].text });
      next++;
    }
    seen++;
  }
  return headings;
}

function decodeEntities(text: string): string {
  return text
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, code: string) => {
      const point = Number(code);
      return point > 0 && point <= 0x10ffff ? String.fromCodePoint(point) : ' ';
    })
    .replace(/&amp;/g, '&');
}
