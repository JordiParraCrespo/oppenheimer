import type { ChartSeries } from '@oppenheimer/design-system-web';

/** The colours a token chart draws, the last one for every model past the others. */
const MODEL_TONES = [
  'chart-1',
  'chart-2',
  'chart-3',
  'muted',
] as const satisfies readonly ChartSeries['tone'][];

/** A token chart's line: one of the busiest models, or every other model summed. */
export interface ModelSeries {
  key: string;
  /** The model's name; `null` for one not reported, and for the summed rest. */
  model: string | null;
  /** Whether this is the line that sums every model past the busiest. */
  rest: boolean;
  tone: ChartSeries['tone'];
  values: number[];
}

/**
 * The lines a token chart draws: the busiest models (the caller passes them by
 * total, most first), then every one after them summed period by period into
 * one line, so a period only a quieter model worked still shows its tokens and
 * ten models never ask for ten colours.
 */
export function modelSeriesOf(
  rows: readonly { model: string | null; values: readonly number[] }[],
): ModelSeries[] {
  const keep = MODEL_TONES.length - 1;
  const lines: ModelSeries[] = rows.slice(0, keep).map((row, index) => ({
    key: String(index),
    model: row.model,
    rest: false,
    tone: MODEL_TONES[index] ?? 'muted',
    values: [...row.values],
  }));
  const others = rows.slice(keep);
  if (others.length === 0) return lines;
  const periods = Math.max(...rows.map((row) => row.values.length));
  lines.push({
    key: 'rest',
    model: null,
    rest: true,
    tone: MODEL_TONES[keep] ?? 'muted',
    values: Array.from({ length: periods }, (_, i) =>
      others.reduce((sum, row) => sum + (row.values[i] ?? 0), 0),
    ),
  });
  return lines;
}
