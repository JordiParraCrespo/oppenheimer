/** A closed set as the inside of a SQL `IN (…)`, so an entity's CHECK is built from the set's own constant. */
export function sqlList(values: readonly string[]): string {
  return values.map((value) => `'${value}'`).join(', ');
}
