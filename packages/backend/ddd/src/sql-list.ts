/**
 * A closed set as the inside of a SQL `IN (…)`, so an entity's CHECK, or the
 * states a query reads, come from the set's own constant. The values are not
 * escaped: hand it our own constants only, and bind anything else as a parameter.
 */
export function sqlList(values: readonly string[]): string {
  return values.map((value) => `'${value}'`).join(', ');
}
