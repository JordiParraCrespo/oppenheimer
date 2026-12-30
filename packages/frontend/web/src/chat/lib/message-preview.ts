/** The preview draws three lines, so a long reply is cut well past them before its markdown is read. */
const PREVIEW_CHARS = 600;

/** A code fence or a table's row: on one line, their marks would read as words. */
const LAID_OUT = /^\s*(```|~~~|\|)/m;

/** Whether a reply's start holds a block that only reads as its words in a preview. */
export function hasLaidOutBlock(source: string): boolean {
  return LAID_OUT.test(source);
}

/** A message's first line with words in it. */
export function firstLine(text: string): string {
  return text.trim().split('\n', 1)[0].trim();
}

/** As much of a reply as its preview reads, by code points, so an emoji at the cut is kept or dropped whole. */
export function previewStart(reply: string): string {
  return [...reply].slice(0, PREVIEW_CHARS).join('');
}
