import type { SessionId } from '@oppenheimer/shared';
import { describe, expect, it } from 'vitest';
import { testId } from '../../__tests__/ids.spec-support';
import { type HourlyWork, type PlanSample, planShares } from '../domain/plan-share.policy';

const at = (iso: string) => Date.parse(iso);
const RANGE = [at('2026-12-04T00:00:00Z'), at('2026-12-05T00:00:00Z')] as const;

const sample = (iso: string, usedPercent: number, over: Partial<PlanSample> = {}): PlanSample => ({
  hostId: testId('host-a'),
  agent: 'claude',
  window: 'seven_day',
  observedAt: at(iso),
  usedPercent,
  resetsAt: null,
  ...over,
});

const work = (
  sessionId: SessionId,
  hourIso: string,
  costWeight: number | null,
  over: Partial<HourlyWork> = {},
): HourlyWork => ({
  sessionId,
  hostId: testId('host-a'),
  agent: 'claude',
  hourStart: at(hourIso),
  costWeight,
  tokens: 1000,
  ...over,
});

describe('planShares', () => {
  // Every session on a host writes the account's readings, and an idle one
  // can write the lower figure it last heard. Regression: 60, 60.5, a stale
  // 55, 61 read the 55 as a reset and charged 61 points for a week that
  // moved 1.
  it('reads a lower figure of the same window as stale, not as a reset', () => {
    const week = { resetsAt: at('2026-12-08T00:00:00Z') };
    const shares = planShares(
      [
        sample('2026-12-04T10:05:00Z', 60, week),
        sample('2026-12-04T10:15:00Z', 60.5, week),
        sample('2026-12-04T10:25:00Z', 55, week),
        sample('2026-12-04T10:35:00Z', 61, week),
      ],
      [work(testId('a'), '2026-12-04T10:00:00Z', 1), work(testId('b'), '2026-12-04T10:00:00Z', 1)],
      ...RANGE,
    );
    expect(shares.get('a')?.sevenDay).toBeCloseTo(0.5);
    expect(shares.get('b')?.sevenDay).toBeCloseTo(0.5);
  });

  // A reset is the window's reset time moving on: what the new window reads
  // is all spent since.
  it('reads a drop with a later reset time as a new window', () => {
    const shares = planShares(
      [
        sample('2026-12-04T10:05:00Z', 90, { resetsAt: at('2026-12-04T10:30:00Z') }),
        sample('2026-12-04T10:45:00Z', 3, { resetsAt: at('2026-12-11T10:30:00Z') }),
      ],
      [work(testId('a'), '2026-12-04T10:00:00Z', 1)],
      ...RANGE,
    );
    expect(shares.get('a')?.sevenDay).toBeCloseTo(3);
  });

  // The window is the account's: two sessions working in one hour split its
  // rise by what each spent. Regression: each session given the whole rise,
  // so two sessions claimed twice what the week moved.
  it('splits a rise among the sessions that worked in its hour, by cost', () => {
    const shares = planShares(
      [sample('2026-12-04T09:50:00Z', 10), sample('2026-12-04T10:20:00Z', 14)],
      [
        work(testId('s1'), '2026-12-04T10:00:00Z', 3),
        work(testId('s2'), '2026-12-04T10:00:00Z', 1),
      ],
      ...RANGE,
    );
    expect(shares.get('s1')?.sevenDay).toBeCloseTo(3);
    expect(shares.get('s2')?.sevenDay).toBeCloseTo(1);
  });

  // A drop is the window resetting, never negative spend: what the later
  // reading shows was all spent since the reset.
  it('reads a drop as a reset and counts the later reading as spent since', () => {
    const shares = planShares(
      [sample('2026-12-04T10:10:00Z', 90), sample('2026-12-04T10:40:00Z', 2)],
      [work(testId('s1'), '2026-12-04T10:00:00Z', 1)],
      ...RANGE,
    );
    expect(shares.get('s1')?.sevenDay).toBeCloseTo(2);
  });

  // Another host's or agent's readings move another account. Regression: a
  // laptop's Codex week charged to a server's Claude Code session.
  it('charges a rise only to sessions on the same host and agent', () => {
    const shares = planShares(
      [
        sample('2026-12-04T10:10:00Z', 5, { hostId: testId('host-b') }),
        sample('2026-12-04T10:40:00Z', 9, { hostId: testId('host-b') }),
      ],
      [work(testId('s1'), '2026-12-04T10:00:00Z', 1)],
      ...RANGE,
    );
    expect(shares.size).toBe(0);
  });

  // The status line can report a rise just after its tokens' hour ends; the
  // rise goes to the hour before when its own hour saw no work.
  it('hands a rise in an idle hour to the hour before', () => {
    const shares = planShares(
      [
        sample('2026-12-04T10:55:00Z', 20, { window: 'five_hour' }),
        sample('2026-12-04T11:02:00Z', 26, { window: 'five_hour' }),
      ],
      [work(testId('s1'), '2026-12-04T10:00:00Z', 1)],
      ...RANGE,
    );
    expect(shares.get('s1')).toEqual({ fiveHour: 6, sevenDay: 0 });
  });

  // A reading before the range only says where the first rise starts.
  // Regression: yesterday's spend counted in today's share.
  it('counts only the rises whose later reading falls in the range', () => {
    const shares = planShares(
      [
        sample('2026-12-03T22:00:00Z', 10),
        sample('2026-12-03T23:30:00Z', 30),
        sample('2026-12-04T00:30:00Z', 31),
      ],
      [
        work(testId('s1'), '2026-12-03T23:00:00Z', 1),
        work(testId('s1'), '2026-12-04T00:00:00Z', 1),
      ],
      ...RANGE,
    );
    expect(shares.get('s1')?.sevenDay).toBeCloseTo(1);
  });

  // With no price anywhere in the hour (a model the table lacks), tokens
  // weigh the split instead of every session getting nothing.
  it('splits by tokens when nothing in the hour has a price', () => {
    const shares = planShares(
      [sample('2026-12-04T10:10:00Z', 0), sample('2026-12-04T10:40:00Z', 4)],
      [
        work(testId('s1'), '2026-12-04T10:00:00Z', null, { tokens: 300 }),
        work(testId('s2'), '2026-12-04T10:00:00Z', null, { tokens: 100 }),
      ],
      ...RANGE,
    );
    expect(shares.get('s1')?.sevenDay).toBeCloseTo(3);
    expect(shares.get('s2')?.sevenDay).toBeCloseTo(1);
  });
});
