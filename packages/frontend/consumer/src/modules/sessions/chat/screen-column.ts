/**
 * A screen's rows without the column an agent draws beside its conversation
 * on a wide screen (OpenCode's), which starts where a line of it, `beside`,
 * does; the rows as they are when that line is not on the screen.
 */
export function cutColumn(rows: readonly string[], beside: RegExp): readonly string[] {
  const side = Math.max(...rows.map((row) => row.search(beside)));
  return side > 0 ? rows.map((row) => row.slice(0, side)) : rows;
}

/** The index of the lowest row that is one of these, or -1. */
export function lowestRow(
  rows: readonly string[],
  is: (row: string, index: number) => boolean,
): number {
  for (let at = rows.length - 1; at >= 0; at--) {
    if (is(rows[at] ?? '', at)) return at;
  }
  return -1;
}
