import { applyEdits, elementEdits, type TextEdit, throughLast } from '@oppenheimer/shared';
import { startOf } from '../../../domain/tools/bot-tool-text.policy';

/** The longest heading kept: a page's heading past it is cut. */
const HEADING_TEXT_MAX = 200;

/** A heading of the page, where it starts in the page's text. */
export interface PageHeading {
  at: number;
  text: string;
}

/** What `web_fetch` read of a page's body: how it was read, its title, its text and its headings in that text. */
export interface PageRead {
  format: 'html' | 'text';
  title: string | null;
  text: string;
  headings: PageHeading[];
}

/**
 * A text page's body as `web_fetch` reads it: HTML (by its content type)
 * as its readable text, with its title and `<h1>`–`<h6>`, anything else
 * as it came, with the headings it marks as Markdown does.
 */
export function readPage(body: string, contentType: string): PageRead {
  if (/html/i.test(contentType)) return { format: 'html', ...readHtml(body) };
  return { format: 'text', title: null, text: body, headings: markdownHeadings(body) };
}

/**
 * An HTML page's title, its readable text, and its headings placed in that
 * text, in one walk: the markup goes through the steps that make its text
 * (hidden parts out, tags cut, entities decoded, whitespace folded) and the
 * place where each heading opens and closes is carried through every step,
 * so a heading's place is where its words ended up. A stray `<` in the
 * page's text that swallows a heading's tag leaves that heading where its
 * words are; no heading after it moves.
 */
export function readHtml(html: string): Omit<PageRead, 'format'> {
  let read: Tracked = { text: html, marks: headingTags(html).flat() };
  for (const editsOf of TEXT_STEPS) read = step(read, editsOf(read.text));
  const { text, marks } = read;
  const headings: PageHeading[] = [];
  for (let index = 0; index < marks.length; index += 2) {
    const inside = text.slice(marks[index], marks[index + 1]);
    const words = inside.replace(/\s+/g, ' ').trim();
    if (!words) continue;
    const at = marks[index] + (inside.length - inside.trimStart().length);
    headings.push({ at, text: startOf(words, HEADING_TEXT_MAX) });
  }
  return { title: titleOf(html), text, headings };
}

/**
 * The headings of a plain-text page that marks them as Markdown does
 * (`# Title`, `## Section`), where each starts; a `#` line inside fenced
 * code is code, not a heading.
 */
export function markdownHeadings(text: string): PageHeading[] {
  const headings: PageHeading[] = [];
  let fenced = false;
  for (const line of text.matchAll(/^.*$/gm)) {
    if (/^\s*(```|~~~)/.test(line[0])) fenced = !fenced;
    const heading = fenced ? null : /^#{1,6}[ \t]+(\S.*)$/.exec(line[0]);
    if (heading) {
      headings.push({ at: line.index, text: startOf(heading[1].trim(), HEADING_TEXT_MAX) });
    }
  }
  return headings;
}

/** One rewrite of a page's text: what it changes in it. */
type Step = (text: string) => TextEdit[];

/**
 * Every match of `pattern` replaced. A pattern that runs on to a `closer` is given
 * it, and is not tried where none is left: each try would read the rest of the page.
 */
function every(
  pattern: RegExp,
  to: string | ((match: RegExpExecArray) => string),
  closer?: string,
): Step {
  return (text) =>
    Array.from((closer ? throughLast(text, closer) : text).matchAll(pattern), (match) => ({
      start: match.index,
      end: match.index + match[0].length,
      to: typeof to === 'string' ? to : to(match),
    }));
}

/** The whitespace at both ends out. */
function trimmed(text: string): TextEdit[] {
  const end = text.trimEnd().length;
  const start = Math.min(text.length - text.trimStart().length, end);
  return [
    { start: 0, end: start, to: '' },
    { start: end, end: text.length, to: '' },
  ];
}

/** The entities a page's text is decoded from, `&amp;` last so `&amp;lt;` stays `&lt;`. */
const DECODE_STEPS: readonly Step[] = [
  every(/&nbsp;/g, ' '),
  every(/&lt;/g, '<'),
  every(/&gt;/g, '>'),
  every(/&quot;/g, '"'),
  every(/&#39;|&apos;/g, "'"),
  every(/&#(\d+);/g, ([, code]) => decodeCodePoint(code)),
  every(/&amp;/g, '&'),
];

/**
 * What makes an HTML page's text, in order: the parts never read
 * (scripts, styles, comments) out, a block's end a line break, any other
 * tag (from a `<` to the next `>`) a space, the entities decoded, runs of
 * spaces folded, blank lines folded, the ends trimmed.
 */
const TEXT_STEPS: readonly Step[] = [
  (text) => elementEdits(text, ['script', 'style', 'noscript', 'svg', 'template'], ' '),
  every(/<!--[\s\S]*?-->/g, ' ', '-->'),
  every(/<(br|\/p|\/div|\/li|\/h[1-6]|\/tr|\/section|\/article)\b[^>]*>/gi, '\n', '>'),
  every(/<[^>]+>/g, ' ', '>'),
  ...DECODE_STEPS,
  every(/[ \t\f\v]+/g, ' '),
  every(/\n\s*\n+/g, '\n\n'),
  trimmed,
];

/** Text being rewritten, and places in it kept as the text changes around them, in order. */
interface Tracked {
  text: string;
  marks: number[];
}

/**
 * `edits` made in `read.text`, each mark moved with the text: past
 * a replaced stretch it shifts by what the stretch gained or lost, inside
 * one it lands at the end of what replaced it.
 */
function step(read: Tracked, edits: readonly TextEdit[]): Tracked {
  let next = 0;
  let shift = 0;
  const marks = read.marks.map((mark) => {
    while (next < edits.length && edits[next].end <= mark) {
      shift += edits[next].to.length - (edits[next].end - edits[next].start);
      next++;
    }
    const edit = edits[next];
    return edit && edit.start < mark ? edit.start + shift + edit.to.length : mark + shift;
  });
  return { text: applyEdits(read.text, edits), marks };
}

/** Where each heading's words start and end in `html`: after its opening tag, before its closing one. */
function headingTags(html: string): [number, number][] {
  const pairs: [number, number][] = [];
  let open: number | null = null;
  for (const tag of throughLast(html, '>').matchAll(/<(\/?)h[1-6]\b[^>]*>/gi)) {
    if (!tag[1]) open = tag.index + tag[0].length;
    else if (open !== null) {
      pairs.push([open, tag.index]);
      open = null;
    }
  }
  return pairs;
}

function titleOf(html: string): string | null {
  const opening = /<title[^>]*>/i.exec(throughLast(html, '>'));
  if (!opening) return null;
  const rest = html.slice(opening.index + opening[0].length);
  const end = rest.search(/<\/title>/i);
  if (end < 0) return null;
  const decoded = DECODE_STEPS.reduce(
    (title, editsOf) => applyEdits(title, editsOf(title)),
    rest.slice(0, end),
  );
  return decoded.replace(/\s+/g, ' ').trim() || null;
}

function decodeCodePoint(code: string): string {
  const point = Number(code);
  return point > 0 && point <= 0x10ffff ? String.fromCodePoint(point) : ' ';
}
