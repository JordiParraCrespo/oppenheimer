import type { Terminal } from '@xterm/xterm';

/** What a row of a drawing ends with: a box's edge, or the blank it is filled out with. */
const DRAWN_END = /(?:[│┃┐┘╮╯]\s*|\s{2})$/u;
const DRAWN_START = /^\s*[│┃┌└╭╰]/u;

/**
 * Whether `text`, on a row xterm marks as wrapped, goes on with the one before
 * it. An agent that fills each row of the screen to its last column (ZCode) has
 * every row marked so, and each is a row of its own.
 */
export function goesOn(before: string | undefined, text: string): boolean {
  return before !== undefined && !DRAWN_END.test(before) && !DRAWN_START.test(text);
}

/**
 * The screen's rows top to bottom, never the scrollback, so a line the agent
 * left behind in its history is not taken for one there now. A row xterm
 * wrapped onto is joined to the one it continues, so a line wider than the
 * grid reads as the one line it is, trimmed once joined: a space the wrap fell
 * on stays between the words it separates. Read no further than the grid: xterm
 * keeps the cells a narrower one cut off, and what they said.
 */
export function screenRows(term: Terminal): string[] {
  const buffer = term.buffer.active;
  const rows: string[] = [];
  for (let row = 0; row < term.rows; row++) {
    const line = buffer.getLine(buffer.baseY + row);
    const text = line?.translateToString(false, 0, term.cols) ?? '';
    if (line?.isWrapped && goesOn(rows.at(-1), text)) rows[rows.length - 1] += text;
    else rows.push(text);
  }
  return rows.map((row) => row.trimEnd());
}
