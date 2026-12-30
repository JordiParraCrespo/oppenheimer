import type { LinePoint } from '@oppenheimer/design-system-web';

/** A share as a whole percent, for a figure ("82%"). */
export function percentOf(share: number): number {
  return Math.round(share * 100);
}

/**
 * A rate's or a level's chart points: each label with every series' value
 * there. A value nothing measured (a day with no input, an hour before the
 * first reading or after now) stays `null`, a gap in the line. Drawn at 0 it
 * would read as a rate of 0, or on the Limits page as a reset.
 */
export function gapPoints(
  labels: readonly string[],
  series: Readonly<Record<string, readonly (number | null)[]>>,
): LinePoint[] {
  return labels.map((label, i) => ({
    label,
    values: Object.fromEntries(
      Object.entries(series).map(([key, values]) => [key, values[i] ?? null]),
    ),
  }));
}
