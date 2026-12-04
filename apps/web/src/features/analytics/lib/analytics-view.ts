import type { Analytics, AnalyticsModel, AnalyticsTotals } from '@oppenheimer/frontend-consumer';

/** A part of a whole, in whole percent; 0 when the whole is 0. */
export function shareOf(part: number, whole: number): number {
  return whole > 0 ? Math.round((part / whole) * 100) : 0;
}

/** Whether the range measured anything at all: time, tokens or tool calls. */
export function measuredAnything(data: Analytics): boolean {
  const { totals } = data;
  return totals.openSeconds > 0 || totals.tokens > 0 || totals.toolCalls > 0;
}

/**
 * What the cost card says under its figure. A cost leaves out tokens with no
 * price, so a change is only drawn when neither range left any out: a priced
 * subtotal set against a full total reads as a rise nobody spent.
 */
export type CostDetail = 'unpriced' | 'previousUnpriced' | 'change';

export function costDetailOf(
  totals: AnalyticsTotals,
  previous: AnalyticsTotals | null,
): CostDetail {
  if (totals.unpricedTokens > 0) return 'unpriced';
  if (previous && previous.unpricedTokens > 0) return 'previousUnpriced';
  return 'change';
}

/** A model's line in the tokens chart: its own, or every model past the first few summed. */
export interface ModelSeries {
  key: string;
  /** `null` for the line that sums the rest. */
  model: string | null;
  byDay: number[];
}

/**
 * The tokens chart's lines: the `keep` models with the most tokens, then one
 * line for the rest, so a range with ten models still draws four colours.
 */
export function modelSeriesOf(models: readonly AnalyticsModel[], keep: number): ModelSeries[] {
  const lines: ModelSeries[] = models
    .slice(0, keep)
    .map((row, index) => ({ key: String(index), model: row.model, byDay: row.tokensByDay }));
  const rest = models.slice(keep);
  if (rest.length) {
    const days = rest[0]?.tokensByDay.length ?? 0;
    lines.push({
      key: 'other',
      model: null,
      byDay: Array.from({ length: days }, (_, day) =>
        rest.reduce((sum, row) => sum + (row.tokensByDay[day] ?? 0), 0),
      ),
    });
  }
  return lines;
}
