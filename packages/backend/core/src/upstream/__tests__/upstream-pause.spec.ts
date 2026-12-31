import { Logger } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { Duration } from '../../time/duration';
import { Time } from '../../time/time';
import { UpstreamPause, type UpstreamPauseStore } from '../upstream-pause';

const STORE_DOWN = 'Could not reach a shared rate-limit pause; holding it in this process only';
const NOW = Time.fromDate(new Date('2026-10-06T12:00:00.000Z'));
const inSeconds = (seconds: number) => NOW.add(Duration.seconds(seconds));

function memoryStore(): UpstreamPauseStore & { values: Map<string, number> } {
  const values = new Map<string, number>();
  return {
    values,
    get: async <T>(key: string) => values.get(key) as T | undefined,
    setMax: async (key: string, value: number) => {
      const kept = Math.max(values.get(key) ?? 0, value);
      values.set(key, kept);
      return kept;
    },
  };
}

describe('UpstreamPause', () => {
  it('holds a bucket until the reset the provider gave, and only that bucket', async () => {
    const pause = new UpstreamPause('github');
    await pause.pause('installation:1', inSeconds(30).toDate(), NOW);

    expect(await pause.pausedUntil('installation:1', inSeconds(29))).toEqual(
      inSeconds(30).toDate(),
    );
    expect(await pause.pausedUntil('installation:2', NOW)).toBeNull();
    expect(await pause.pausedUntil('installation:1', inSeconds(30))).toBeNull();
  });

  it('shares a pause through the store, so another replica stops too', async () => {
    const store = memoryStore();
    await new UpstreamPause('github', store).pause('app', inSeconds(60).toDate(), NOW);

    expect(await new UpstreamPause('github', store).pausedUntil('app', NOW)).toEqual(
      inSeconds(60).toDate(),
    );
  });

  it('keeps the shared pause for as long as it lasts, in whole seconds rounded up', async () => {
    const setMax = vi.fn(async (_key: string, value: number, _ttlSeconds: number) => value);
    const pause = new UpstreamPause('github', { get: async () => undefined, setMax });
    const resetAt = NOW.add(Duration.milliseconds(30_001));

    await pause.pause('app', resetAt.toDate(), NOW);

    expect(setMax).toHaveBeenCalledWith(
      'upstream:pause:github:app',
      resetAt.toEpochMilliseconds(),
      31,
    );
  });

  it('never lets a replica that learned a shorter reset cut another’s pause short', async () => {
    const store = memoryStore();
    await new UpstreamPause('github', store).pause('installation:1', inSeconds(60).toDate(), NOW);

    // Replica B saw no reset header and pauses for the floor; the pause it reports is the shared one.
    const b = new UpstreamPause('github', store, { defaultPauseMs: 1_000 });
    expect(await b.pause('installation:1', null, NOW)).toEqual(inSeconds(60).toDate());
    expect(
      await new UpstreamPause('github', store).pausedUntil('installation:1', inSeconds(2)),
    ).toEqual(inSeconds(60).toDate());
  });

  it('pauses for the default when the provider gave no reset, and never past the cap', async () => {
    const pause = new UpstreamPause('google', undefined, {
      defaultPauseMs: 5_000,
      maxPauseMs: 60_000,
    });

    expect(await pause.pause('a', null, NOW)).toEqual(inSeconds(5).toDate());
    expect(await pause.pause('b', inSeconds(86_400).toDate(), NOW)).toEqual(inSeconds(60).toDate());
  });

  it('still pauses for a second when the reset is already past, as their clock and ours differ', async () => {
    const pause = new UpstreamPause('google');

    expect(await pause.pause('a', inSeconds(-5).toDate(), NOW)).toEqual(inSeconds(1).toDate());
  });

  it('keeps working on what this process knows when the store is down', async () => {
    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    const broken: UpstreamPauseStore = {
      get: vi.fn().mockRejectedValue(new Error('redis down')),
      setMax: vi.fn().mockRejectedValue(new Error('redis down')),
    };
    const pause = new UpstreamPause('github', broken);
    await pause.pause('app', inSeconds(10).toDate(), NOW);

    expect(await pause.pausedUntil('app', NOW)).toEqual(inSeconds(10).toDate());
    // One message for every system, so the log groups them; which one is a field.
    expect(warn.mock.calls.map(([line]) => line)).toEqual([
      expect.objectContaining({ message: STORE_DOWN, system: 'github', action: 'write' }),
      expect.objectContaining({ message: STORE_DOWN, system: 'github', action: 'read' }),
    ]);
  });
});
