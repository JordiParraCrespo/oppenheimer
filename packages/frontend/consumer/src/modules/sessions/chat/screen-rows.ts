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
