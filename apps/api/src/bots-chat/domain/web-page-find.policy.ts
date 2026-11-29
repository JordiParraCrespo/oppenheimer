import { startOf } from './bot-tool-text.policy';

/** The longest `find` a bot may ask `web_fetch` for. */
export const PAGE_FIND_MAX = 200;
/** Passages one find returns, at most: the first ones in the page. */
export const PAGE_FIND_PASSAGES_MAX = 5;
/** Text kept on each side of a match. */
const CONTEXT_CHARS = 400;
/** The most one passage holds, matches merged into it included. */
const PASSAGE_MAX = 1_200;

/** A heading of the page, where it starts in the page's text. */
export interface PageHeading {
  at: number;
  text: string;
}

/** A stretch of the page around one or more matches, under the heading above it. */
export interface PagePassage {
  /** Where the passage starts in the page's text. */
  at: number;
  /** The heading above its first match. */
  heading: string | null;
  text: string;
}

/** What a find came to: how many matches the whole text has, and the first passages around them. */
export interface PageFind {
  matches: number;
  passages: PagePassage[];
}

/**
 * Every place `find` occurs in `text`, as a literal (any case, any run of
 * whitespace where it has a space), and the first
 * `PAGE_FIND_PASSAGES_MAX` stretches around them with the heading each sits
 * under. The whole text is searched, not the start `web_fetch` shows, so a
 * row deep in a long timetable is found; what comes back is bounded
 * whatever the page or the needle (a match for "the" on every line still
 * returns five passages of at most `PASSAGE_MAX` characters).
 */
export function findInPage(text: string, headings: readonly PageHeading[], find: string): PageFind {
  const words = find.trim().split(/\s+/).filter(Boolean).map(escapeRegExp);
  if (words.length === 0) return { matches: 0, passages: [] };
  const pattern = new RegExp(words.join('\\s+'), 'giu');
  const windows: { start: number; end: number; first: number }[] = [];
  let matches = 0;
  for (const match of text.matchAll(pattern)) {
    matches++;
    const start = Math.max(0, match.index - CONTEXT_CHARS);
    // A needle's spaces match any run of whitespace, so a match is held to the passage's size too.
    const end = Math.min(
      text.length,
      match.index + match[0].length + CONTEXT_CHARS,
      start + PASSAGE_MAX,
    );
    const last = windows.at(-1);
    if (last && start <= last.end && end - last.start <= PASSAGE_MAX) last.end = end;
    else if (windows.length < PAGE_FIND_PASSAGES_MAX) {
      // A passage starts where the one before ended, or at its match if that ended past it.
      const from = last ? Math.max(start, Math.min(last.end, match.index)) : start;
      windows.push({ start: from, end, first: match.index });
    }
  }
  const passages = windows.map(({ start, end, first }) => ({
    at: start,
    heading: headingAbove(headings, first),
    text: excerpt(text, start, end),
  }));
  return { matches, passages };
}

/**
 * The headings of a plain-text page that marks them as Markdown does
 * (`# Title`, `## Section`), where each starts.
 */
export function markdownHeadings(text: string): PageHeading[] {
  const headings: PageHeading[] = [];
  let fenced = false;
  for (const line of text.matchAll(/^.*$/gm)) {
    if (/^\s*(```|~~~)/.test(line[0])) fenced = !fenced;
    const heading = fenced ? null : /^#{1,6}[ \t]+(\S.*)$/.exec(line[0]);
    if (heading) headings.push({ at: line.index, text: startOf(heading[1].trim(), PAGE_FIND_MAX) });
  }
  return headings;
}

/** The last heading that starts at or before `at`. */
function headingAbove(headings: readonly PageHeading[], at: number): string | null {
  let found: string | null = null;
  for (const heading of headings) {
    if (heading.at > at) break;
    found = heading.text;
  }
  return found;
}

/** `text` from `start` to `end`, an ellipsis where it was cut mid-page, no character broken in two. */
function excerpt(text: string, start: number, end: number): string {
  const slice = text
    .slice(start, end)
    .replace(/^[\uDC00-\uDFFF]/, '')
    .replace(/[\uD800-\uDBFF]$/, '');
  return `${start > 0 ? '…' : ''}${slice.trim()}${end < text.length ? '…' : ''}`;
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
