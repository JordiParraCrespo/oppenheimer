import { Duration } from '@oppenheimer/shared/time';
import { describe, expect, it } from 'vitest';
import { isPastRunLimit, runLimitCutoff } from '../domain/runs/run-limit.policy';

const HOUR_SECONDS = Duration.hours(1).toSeconds();
const NOW = new Date('2028-02-29T00:30:00.000Z');

describe('the run limit', () => {
  it('counts back from now, over the leap day’s midnight', () => {
    expect(runLimitCutoff(HOUR_SECONDS, NOW)).toEqual(new Date('2028-02-28T23:30:00.000Z'));
  });

  // What breaks this: the sweep stopping a run the slot count still holds a place for.
  it('is passed a millisecond after it, not at it', () => {
    expect(isPastRunLimit(new Date('2028-02-28T23:30:00.000Z'), HOUR_SECONDS, NOW)).toBe(false);
    expect(isPastRunLimit(new Date('2028-02-28T23:29:59.999Z'), HOUR_SECONDS, NOW)).toBe(true);
  });
});
