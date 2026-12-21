/**
 * A search a list's API takes: trimmed, and cut to `max` UTF-16 units (the
 * API's limit on its `q`) on a code point, so a long paste is still a search
 * rather than a 400 that Try again can never get past, and no emoji is split
 * in half.
 */
export function searchQueryOf(text: string, max: number): string {
  let kept = '';
  for (const point of text.trim()) {
    if (kept.length + point.length > max) break;
    kept += point;
  }
  return kept.trimEnd();
}
