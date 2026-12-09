/** A point inside a chart's 100×100 plot. */
type At = readonly [number, number];

/**
 * A series' points split where it has no value, so a line stops at the last
 * reading and starts again at the next one instead of falling to 0 between.
 */
export function runsOf(
  points: readonly { values: Readonly<Record<string, number | null>> }[],
  key: string,
  at: (i: number, value: number) => At,
): (readonly At[])[] {
  const runs: At[][] = [];
  let run: At[] | null = null;
  points.forEach((p, i) => {
    const value = p.values[key];
    if (value === null) {
      run = null;
      return;
    }
    if (run === null) {
      run = [];
      runs.push(run);
    }
    run.push(at(i, value ?? 0));
  });
  return runs;
}

/** A run of one point has no segment to draw, so it is drawn as a dot: a zero-length stroke with round caps. */
export function linePath(at: readonly At[]) {
  const only = at.length === 1 ? at[0] : undefined;
  if (only) return `M${only[0]} ${only[1]} L${only[0]} ${only[1]}`;
  return at.map(([px, py], i) => `${i ? 'L' : 'M'}${px} ${py}`).join(' ');
}

/**
 * A monotone cubic through the points (Fritsch–Carlson): smooth, and it never
 * overshoots a value, so a curve never dips under zero or above a peak.
 */
export function monotonePath(points: readonly At[]) {
  const n = points.length;
  const first = points[0];
  if (!first) return '';
  if (n < 2) return `M${first[0]} ${first[1]}`;
  const slope: number[] = [];
  for (let i = 0; i < n - 1; i++) {
    const [x0, y0] = points[i] as [number, number];
    const [x1, y1] = points[i + 1] as [number, number];
    slope.push((y1 - y0) / (x1 - x0));
  }
  const m: number[] = points.map((_, i) => {
    if (i === 0) return slope[0] ?? 0;
    if (i === n - 1) return slope[n - 2] ?? 0;
    const a = slope[i - 1] ?? 0;
    const b = slope[i] ?? 0;
    return a * b <= 0 ? 0 : (a + b) / 2;
  });
  for (let i = 0; i < n - 1; i++) {
    const d = slope[i] ?? 0;
    if (d === 0) {
      m[i] = 0;
      m[i + 1] = 0;
      continue;
    }
    const a = (m[i] ?? 0) / d;
    const b = (m[i + 1] ?? 0) / d;
    const s = a * a + b * b;
    if (s > 9) {
      const t = 3 / Math.sqrt(s);
      m[i] = t * a * d;
      m[i + 1] = t * b * d;
    }
  }
  let out = `M${first[0]} ${first[1]}`;
  for (let i = 0; i < n - 1; i++) {
    const [x0, y0] = points[i] as [number, number];
    const [x1, y1] = points[i + 1] as [number, number];
    const h = (x1 - x0) / 3;
    out += ` C${x0 + h} ${y0 + (m[i] ?? 0) * h} ${x1 - h} ${y1 - (m[i + 1] ?? 0) * h} ${x1} ${y1}`;
  }
  return out;
}
