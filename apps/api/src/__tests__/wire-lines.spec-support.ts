/**
 * A response as the bytes `JSON.stringify` sends, broken into lines for a
 * snapshot: one per member, and one per row of a list of objects. The members'
 * order, the numbers as they print and `null` against `0` are all in it, and
 * all of them are the contract.
 */
export function wireLines(response: object): string {
  return Object.entries(response)
    .flatMap(([key, value]) =>
      Array.isArray(value) && typeof value[0] === 'object' && value[0] !== null
        ? [`${key}:`, ...value.map((row) => `  ${JSON.stringify(row)}`)]
        : [`${key}: ${JSON.stringify(value)}`],
    )
    .join('\n');
}
