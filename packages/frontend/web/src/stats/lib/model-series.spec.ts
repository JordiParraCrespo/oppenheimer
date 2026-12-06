import { describe, expect, it } from 'vitest';
import { modelSeriesOf } from './model-series';

/**
 * A token chart draws the busiest models and sums the rest into one line, so
 * a period only a fourth model worked still shows its tokens instead of
 * reading as no usage under a headline total that counts them, and ten models
 * never ask for ten colours.
 */
describe('modelSeriesOf', () => {
  const row = (model: string | null, values: number[]) => ({ model, values });

  it('keeps every model, an unreported one included, when there are no more than it draws', () => {
    const lines = modelSeriesOf([row('sonnet', [5, 1]), row(null, [0, 2])]);
    expect(lines.map((line) => [line.model, line.rest, line.values])).toEqual([
      ['sonnet', false, [5, 1]],
      [null, false, [0, 2]],
    ]);
  });

  it('sums the models past the busiest into one line, period by period', () => {
    const lines = modelSeriesOf([
      row('a', [9, 9]),
      row('b', [5, 5]),
      row('c', [3, 3]),
      row('d', [0, 4]),
      row('e', [1, 0]),
    ]);
    expect(lines).toHaveLength(4);
    expect(lines.at(-1)).toMatchObject({ model: null, rest: true, tone: 'muted', values: [1, 4] });
    expect(new Set(lines.map((line) => line.key)).size).toBe(4);
  });
});
