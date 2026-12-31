/** A closed set as the inside of an SQL `IN (…)`, for a CHECK that reads the constants the schema reads. */
export function sqlList(values: readonly string[]): string {
  return values.map((value) => `'${value}'`).join(', ');
}
