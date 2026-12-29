import { describe, expect, it } from 'vitest';
import { gapPoints } from '../lib/ai-figures';

describe('gapPoints', () => {
  // A limit curve at 0 before its first reading and after now read as resets that never happened.
  it('keeps a value nothing measured as a gap, never 0', () => {
    const points = gapPoints(['Nov 8', 'Nov 9', 'Nov 10', 'Nov 11'], {
      week: [null, 40, 55, null],
    });
    expect(points.map((point) => point.values.week)).toEqual([null, 40, 55, null]);
  });

  it('keeps a measured 0, the drop a reset draws', () => {
    expect(gapPoints(['Nov 8', 'Nov 9'], { week: [80, 0] })[1]?.values.week).toBe(0);
  });

  it('leaves a series shorter than the labels with gaps at the end', () => {
    expect(gapPoints(['Nov 8', 'Nov 9'], { rate: [50] })[1]?.values.rate).toBeNull();
  });
});
