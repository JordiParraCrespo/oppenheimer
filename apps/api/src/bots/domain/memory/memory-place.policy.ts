import { givenPlaces, linesInPlace, type MemoryPlacement } from '@oppenheimer/shared/bots';

/**
 * A line's new place: the `nth` of `count` lines that go together between
 * `above` and `below`, two that stay where they are. Null past either end.
 */
export interface PlacedLine {
  id: string;
  above: string | null;
  below: string | null;
  nth: number;
  count: number;
}

/** Where `places` puts its lines among those of the document, given as they stand now, from the top. */
export function placedLinesOf(
  lines: readonly { id: string }[],
  places: readonly MemoryPlacement[],
): PlacedLine[] {
  const placed = new Set(givenPlaces(lines, places).map(({ id }) => id));
  const placedLines: PlacedLine[] = [];
  let above: string | null = null;
  let together: string[] = [];
  const settle = (below: string | null) => {
    const count = together.length;
    placedLines.push(...together.map((id, index) => ({ id, above, below, nth: index + 1, count })));
    above = below;
    together = [];
  };
  for (const { id } of linesInPlace(lines, places)) {
    if (placed.has(id)) together.push(id);
    else settle(id);
  }
  settle(null);
  return placedLines;
}
