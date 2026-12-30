import type { Terminal } from '@xterm/xterm';

/**
 * The screen's rows top to bottom, never the scrollback, so a line the agent
 * left behind in its history is not taken for one there now. A row xterm
 * wrapped onto is joined to the one it continues, so a line wider than the
 * grid reads as the one line it is, trimmed once joined: a space the wrap fell
 * on stays between the words it separates.
 */
export function screenRows(term: Terminal): string[] {
  const buffer = term.buffer.active;
  const rows: string[] = [];
  for (let row = 0; row < term.rows; row++) {
    const line = buffer.getLine(buffer.baseY + row);
    const text = line?.translateToString(false) ?? '';
    if (line?.isWrapped && rows.length > 0) rows[rows.length - 1] += text;
    else rows.push(text);
  }
  return rows.map((row) => row.trimEnd());
}
