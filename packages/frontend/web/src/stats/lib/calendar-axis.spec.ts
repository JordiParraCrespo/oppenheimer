import { describe, expect, it } from 'vitest';
import { calendarAxis } from './calendar-axis';

// "Nov 10" under every other bar overlaps its neighbour at a phone's width; a day number does not.
describe('a bar chart’s calendar axis', () => {
  it('labels a bar with its day of the month, and names the month under the first bar in it', () => {
    expect(calendarAxis(['2026-10-26', '2026-11-02', '2026-11-09'], 'en')).toEqual([
      { label: '26', sublabel: 'Oct' },
      { label: '2', sublabel: 'Nov' },
      { label: '9', sublabel: undefined },
    ]);
  });
});
