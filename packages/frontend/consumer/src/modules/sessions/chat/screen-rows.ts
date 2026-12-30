/** How many rows of the bottom of the screen a dialog is looked for in. */
export const DIALOG_ROWS = 40;

/** The index of the lowest row that is one of these, or -1. */
export function lowestRow<Row>(
  rows: readonly Row[],
  is: (row: Row, index: number) => boolean,
): number {
  for (let at = rows.length - 1; at >= 0; at--) {
    const row = rows[at];
    if (row !== undefined && is(row, at)) return at;
  }
  return -1;
}

/** The box's top edge, with what is written in it. */
const TOP = /^\s*[╭┌]─*\s*(.*?)\s*─*[╮┐]\s*$/u;
const BOTTOM = /^\s*[╰└]─{8,}[╯┘]\s*$/u;
const INSIDE = /^\s*[│┃] ?(.*?)\s*[│┃]\s*$/u;

/** The lowest box on the screen: what its edge says, its rows, how wide they can be, and the first row under it. */
export function lowestBox(rows: readonly string[]) {
  const bottom = lowestRow(rows, (row) => BOTTOM.test(row));
  const top = lowestRow(rows.slice(0, Math.max(0, bottom)), (row) => !INSIDE.test(row));
  const edge = TOP.exec(rows[top] ?? '')?.[1];
  if (edge === undefined) return null;
  return {
    edge,
    // Of its bottom edge, which holds no words: its two sides, each with a blank.
    width: (rows[bottom] ?? '').trim().length - 4,
    inside: rows.slice(top + 1, bottom).map((row) => INSIDE.exec(row)?.[1] ?? ''),
    under: rows.slice(bottom + 1).find((row) => row.trim() !== '') ?? '',
  };
}
