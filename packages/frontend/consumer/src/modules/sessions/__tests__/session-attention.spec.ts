import { describe, expect, it } from 'vitest';
import { AttentionClock, type AttentionState } from '../session-attention';

const MAX_GAP_MS = 60_000;
const MINUTE = 60_000;

const at = (iso: string) => new Date(iso).getTime();
const state = (over: Partial<AttentionState> = {}): AttentionState => ({
  visible: true,
  focused: true,
  lastInputAt: at('2026-12-04T10:00:00Z'),
  idleMs: 60_000,
  ...over,
});
const clockAt = (iso: string, first: AttentionState = state()) =>
  new AttentionClock(at(iso), first, MAX_GAP_MS);
/** Ticks every minute from `from` to `to`, holding `held`. */
const tickThrough = (clock: AttentionClock, from: number, to: number, held = state()) => {
  for (let now = from + MINUTE; now <= to; now += MINUTE) clock.tick(now, held);
};

describe('AttentionClock', () => {
  // Attended time ends at the last input plus the threshold, not at the tick
  // that notices. Regression: a person who walked away credited with the
  // whole interval until the next check.
  it('stops attended time at the last input plus the idle threshold', () => {
    const clock = clockAt('2026-12-04T10:00:00Z');
    tickThrough(clock, at('2026-12-04T10:00:00Z'), at('2026-12-04T10:05:00Z'));

    expect(clock.buckets()).toEqual([
      { hourStart: '2026-12-04T10:00:00.000Z', openSeconds: 300, attendedSeconds: 60 },
    ]);
  });

  // A hidden tab counts nothing; a visible one without focus is open only.
  // Regression: time counted for a tab behind another, or attended time for
  // a window the person was not in.
  it('counts open time only while visible, and attended only while also focused', () => {
    const clock = clockAt('2026-12-04T10:00:00Z', state({ focused: false }));
    clock.tick(at('2026-12-04T10:00:30Z'), state({ visible: false }));
    clock.tick(at('2026-12-04T10:10:00Z'), state());

    expect(clock.buckets()).toEqual([
      { hourStart: '2026-12-04T10:00:00.000Z', openSeconds: 30, attendedSeconds: 0 },
    ]);
  });

  // An interval across the hour is split between the two hours.
  it('splits an interval at the hour', () => {
    const input = at('2026-12-04T10:59:30Z');
    const clock = new AttentionClock(input, state({ lastInputAt: input }), MAX_GAP_MS);
    clock.tick(at('2026-12-04T11:00:30Z'), state({ lastInputAt: input }));

    expect(clock.buckets()).toEqual([
      { hourStart: '2026-12-04T10:00:00.000Z', openSeconds: 30, attendedSeconds: 30 },
      { hourStart: '2026-12-04T11:00:00.000Z', openSeconds: 30, attendedSeconds: 30 },
    ]);
  });

  // A send happens only when a total grew since the last one, and a clock
  // that went back never takes time away.
  it('says it moved only when a total grew, and never counts backwards', () => {
    const clock = clockAt('2026-12-04T10:00:00Z');
    clock.tick(at('2026-12-04T10:00:10Z'), state());
    expect(clock.moved).toBe(true);
    clock.markSent(clock.buckets());

    clock.tick(at('2026-12-04T09:00:00Z'), state());
    expect(clock.moved).toBe(false);
    clock.tick(at('2026-12-04T10:00:20Z'), state());
    expect(clock.buckets()[0]?.openSeconds).toBe(20);
  });

  // A tick that comes long after the one before means the timer did not run:
  // the machine slept with the tab in front. Regression: a night asleep
  // counted as eight hours open.
  it('counts nothing across a gap the timer could not have left', () => {
    const clock = clockAt('2026-12-04T10:00:00Z');
    clock.tick(at('2026-12-04T10:00:30Z'), state());
    clock.tick(at('2026-12-04T18:00:30Z'), state());
    clock.tick(at('2026-12-04T18:01:00Z'), state());

    expect(clock.buckets()).toEqual([
      { hourStart: '2026-12-04T10:00:00.000Z', openSeconds: 30, attendedSeconds: 30 },
      { hourStart: '2026-12-04T18:00:00.000Z', openSeconds: 30, attendedSeconds: 0 },
    ]);
  });

  // A pane left open for days sends only the hours that grew, never more than
  // a request takes. Regression: on its 49th hour every send was refused and
  // all later time was lost.
  it('sends only the hours that grew, at most 48 at a time, and resends what failed', () => {
    const start = at('2026-12-01T00:00:00Z');
    const clock = new AttentionClock(start, state(), MAX_GAP_MS);
    tickThrough(clock, start, start + 72 * 60 * MINUTE);

    const first = clock.buckets();
    expect(first).toHaveLength(48);
    expect(first[0]?.hourStart).toBe('2026-12-01T00:00:00.000Z');
    clock.markSent(first);
    const second = clock.buckets();
    expect(second).toHaveLength(24);
    expect(second[0]?.hourStart).toBe('2026-12-03T00:00:00.000Z');
    clock.markSent(second);
    expect(clock.moved).toBe(false);

    clock.tick(start + (72 * 60 + 1) * MINUTE, state());
    const failed = clock.buckets();
    expect(failed.map((bucket) => bucket.hourStart)).toEqual(['2026-12-04T00:00:00.000Z']);
    clock.markSent(failed);
    clock.markUnsent(failed);
    expect(clock.buckets()).toEqual(failed);
  });

  // An hour that held less than a second is nothing to send, and must not
  // hold one of a request's 48 places for ever. Regression: such an hour
  // stayed waiting and the clock said it moved after every send.
  it('lets go of an hour that held less than a second', () => {
    const clock = clockAt('2026-12-04T10:59:59.600Z');
    clock.tick(at('2026-12-04T11:00:00Z'), state({ visible: false }));
    expect(clock.buckets()).toEqual([]);
    expect(clock.moved).toBe(false);
  });
});
