/** Where a line of a bot's memory stands: under the line `after`, or on top when it is null. */
export interface MemoryPlacement {
  id: string;
  after: string | null;
}

/** The places that can be given: a line under one that is not there keeps its own. */
export function givenPlaces(
  lines: readonly { id: string }[],
  places: readonly MemoryPlacement[],
): MemoryPlacement[] {
  const listed = new Set(lines.map(({ id }) => id));
  return places.filter(
    ({ id, after }) => listed.has(id) && (after === null || listed.has(after)) && id !== after,
  );
}

/**
 * The lines with each of `places` given, the others in the order they came
 * in. A line may stand under another one that is placed too; several under the
 * same line keep the order they are named in. Lines that only stand under each
 * other have no place among the rest, and go on top.
 */
export function linesInPlace<Line extends { id: string }>(
  lines: readonly Line[],
  places: readonly MemoryPlacement[],
): Line[] {
  const given = givenPlaces(lines, places);
  const lineOf = new Map(lines.map((line) => [line.id, line]));
  const under = new Map<string | null, string[]>();
  for (const { id, after } of given) under.set(after, [...(under.get(after) ?? []), id]);
  const placed = new Set(given.map(({ id }) => id));
  const inOrder: Line[] = [];
  const left = new Set(lineOf.keys());
  const stand = (from: readonly string[]) => {
    const next = [...from].reverse();
    for (let id = next.pop(); id !== undefined; id = next.pop()) {
      const line = lineOf.get(id);
      if (!line || !left.delete(id)) continue;
      inOrder.push(line);
      next.push(...[...(under.get(id) ?? [])].reverse());
    }
  };
  stand(under.get(null) ?? []);
  stand(lines.map(({ id }) => id).filter((id) => !placed.has(id)));
  return [...lines.filter(({ id }) => left.has(id)), ...inOrder];
}
