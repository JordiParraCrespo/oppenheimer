/**
 * A search a list's API takes: trimmed, and cut on a code point to `max` UTF-16
 * units, so a long paste is still a search rather than a 400 that Try again can
 * never get past, and no emoji is split in half. `max` is the API's limit on its
 * `q`, which counts code points, and they are never more.
 */
export function searchQueryOf(text: string, max: number): string {
  let kept = '';
  for (const point of text.trim()) {
    if (kept.length + point.length > max) break;
    kept += point;
  }
  return kept.trimEnd();
}
