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
