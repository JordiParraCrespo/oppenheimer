import { promptText } from '../../../domain/tools/bot-prompt-text.policy';
import { fenceUntrusted, startOf } from '../../../domain/tools/bot-tool-text.policy';
import type { PageHeading, PageRead } from './web-page-text.policy';

/** The longest `find` a bot may ask `web_fetch` for. */
export const PAGE_FIND_MAX = 200;
/** Passages one find returns, at most: the first ones in the page. */
export const PAGE_FIND_PASSAGES_MAX = 5;
/** The most of a page's text a fetch without `find` hands the model. */
const PAGE_TEXT_MAX = 20_000;
/** What a find that matched nothing shows of the page's start, so the bot can tell it is the page it meant. */
const NO_MATCH_START_MAX = 1_500;
/** Less text than this from an HTML page reads as a page its scripts build, not one with nothing in it. */
const THIN_PAGE_TEXT = 500;
/** Text kept on each side of a match. */
const CONTEXT_CHARS = 400;
/** The most one passage holds, matches merged into it included. */
const PASSAGE_MAX = 1_200;

/** A stretch of the page around one or more matches, under the heading above it. */
export interface PagePassage {
  /** Where the passage starts in the page's text. */
  at: number;
  /** The heading above its first match. */
  heading: string | null;
  text: string;
}

/** A page as `web_fetch` read it, and whether the body was cut at the fetch's limit. */
export type FetchedPage = Pick<PageRead, 'format' | 'text' | 'headings'> & { truncated: boolean };

/**
 * What a find came to: the passages around the first matches, with how
 * many the whole text has; or no match, told apart by what that means:
 * the page was read whole, it was cut at the fetch's limit (the rest
 * unread), or almost no text came out of it (so its absence proves nothing).
 */
export type PageFind =
  | { kind: 'found'; matches: number; passages: PagePassage[] }
  | { kind: 'none'; read: 'whole' | 'cut' | 'thin' };

/**
 * Every place `find` occurs in `text`, as a literal (any case, any run of
 * whitespace where it has a space), and the first
 * `PAGE_FIND_PASSAGES_MAX` stretches around them with the heading each sits
 * under. The whole text is searched, not the start `web_fetch` shows, so a
 * row deep in a long timetable is found; what comes back is bounded
 * whatever the page or the needle (a match for "the" on every line still
 * returns five passages of at most `PASSAGE_MAX` characters).
 */
export function findInPage(page: FetchedPage, find: string): PageFind {
  const { text, headings } = page;
  const words = find.trim().split(/\s+/).filter(Boolean).map(escapeRegExp);
  const pattern = words.length > 0 ? new RegExp(words.join('\\s+'), 'giu') : null;
  const windows: { start: number; end: number; first: number }[] = [];
  let matches = 0;
  for (const match of pattern ? text.matchAll(pattern) : []) {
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
  if (windows.length > 0) {
    const passages = windows.map(({ start, end, first }) => ({
      at: start,
      heading: headingAbove(headings, first),
      text: excerpt(text, start, end),
    }));
    return { kind: 'found', matches, passages };
  }
  if (page.format === 'html' && text.length < THIN_PAGE_TEXT) return { kind: 'none', read: 'thin' };
  return { kind: 'none', read: page.truncated ? 'cut' : 'whole' };
}

/**
 * What `web_fetch` answers of a page it fetched, after the line that says
 * where it ended up: without `find`, the page's start; with it, what the
 * find came to. Every word that came from the page is fenced as data.
 */
export function webFetchAnswer(page: FetchedPage, find: string | undefined): string[] {
  if (find === undefined) {
    const cut = page.text.length > PAGE_TEXT_MAX || page.truncated;
    return [
      ...fenced(startOf(page.text, PAGE_TEXT_MAX)),
      cut ? promptText('web/tools.web-fetch-page-longer-only') : '',
    ].filter(Boolean);
  }
  const found = findInPage(page, find);
  const length = page.text.length.toLocaleString('en-US');
  const quoted = JSON.stringify(find);
  if (found.kind === 'none') {
    if (found.read === 'thin') {
      return [promptText('web/tools.web-fetch-no-match-thin', { length }), ...fenced(page.text)];
    }
    if (found.read === 'cut') {
      return [promptText('web/tools.web-fetch-no-match-cut', { find: quoted, length })];
    }
    return [
      promptText('web/tools.web-fetch-no-match', { find: quoted, length }),
      ...fenced(startOf(page.text, NO_MATCH_START_MAX)),
    ];
  }
  const { matches, passages } = found;
  const body = passages
    .map((passage, index) => {
      const under = passage.heading ? `, under the heading "${passage.heading}"` : '';
      return `[${index + 1}] at character ${passage.at.toLocaleString('en-US')}${under}:\n${passage.text}`;
    })
    .join('\n\n');
  return [
    promptText('web/tools.web-fetch-found', {
      find: quoted,
      matches: String(matches),
      suffix: matches === 1 ? '' : 's',
      length,
      readHow: promptText(
        page.truncated ? 'web/tools.web-fetch-read-start' : 'web/tools.web-fetch-read-whole',
      ),
      shown: String(passages.length),
      shownSuffix: passages.length === 1 ? '' : 's',
    }),
    ...fenced(body),
  ];
}

/** Text from the page, said to be data and fenced as such. */
function fenced(text: string): string[] {
  return [promptText('web/tools.web-fetch-page-below-data'), fenceUntrusted('web_page', text)];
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
