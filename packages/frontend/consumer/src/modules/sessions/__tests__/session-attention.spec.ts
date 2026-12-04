import { describe, expect, it } from 'vitest';
import { AttentionClock, type AttentionState } from '../session-attention';

const at = (iso: string) => new Date(iso).getTime();
const state = (over: Partial<AttentionState> = {}): AttentionState => ({
  visible: true,
  focused: true,
  lastInputAt: at('2026-12-04T10:00:00Z'),
  idleMs: 60_000,
  ...over,
});

describe('AttentionClock', () => {
  // Attended time ends at the last input plus the threshold, not at the tick
  // that notices. Regression: a person who walked away credited with the
  // whole interval until the next check.
  it('stops attended time at the last input plus the idle threshold', () => {
    const clock = new AttentionClock(at('2026-12-04T10:00:00Z'), state());
    clock.tick(at('2026-12-04T10:05:00Z'), state());

    expect(clock.buckets()).toEqual([
      { hourStart: '2026-12-04T10:00:00.000Z', openSeconds: 300, attendedSeconds: 60 },
    ]);
  });

  // A hidden tab counts nothing; a visible one without focus is open only.
  // Regression: time counted for a tab behind another, or attended time for
  // a window the person was not in.
  it('counts open time only while visible, and attended only while also focused', () => {
    const clock = new AttentionClock(at('2026-12-04T10:00:00Z'), state({ focused: false }));
    clock.tick(at('2026-12-04T10:00:30Z'), state({ visible: false }));
    clock.tick(at('2026-12-04T10:10:00Z'), state());

    expect(clock.buckets()).toEqual([
      { hourStart: '2026-12-04T10:00:00.000Z', openSeconds: 30, attendedSeconds: 0 },
    ]);
  });

  // An interval across the hour is split between the two hours.
  it('splits an interval at the hour', () => {
    const input = at('2026-12-04T10:59:30Z');
    const clock = new AttentionClock(input, state({ lastInputAt: input }));
    clock.tick(at('2026-12-04T11:00:30Z'), state({ lastInputAt: input }));

    expect(clock.buckets()).toEqual([
      { hourStart: '2026-12-04T10:00:00.000Z', openSeconds: 30, attendedSeconds: 30 },
      { hourStart: '2026-12-04T11:00:00.000Z', openSeconds: 30, attendedSeconds: 30 },
    ]);
  });

  // A send happens only when a total grew since the last one, and a clock
  // that went back never takes time away.
  it('says it moved only when a total grew, and never counts backwards', () => {
    const clock = new AttentionClock(at('2026-12-04T10:00:00Z'), state());
    clock.tick(at('2026-12-04T10:00:10Z'), state());
    expect(clock.moved).toBe(true);
    clock.markSent();

    clock.tick(at('2026-12-04T09:00:00Z'), state());
    expect(clock.moved).toBe(false);
    expect(clock.buckets()[0]?.openSeconds).toBe(10);
  });
});
