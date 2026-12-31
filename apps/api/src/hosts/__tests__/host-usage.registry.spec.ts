import { describe, expect, it, vi } from 'vitest';
import { testId } from '../../__tests__/ids.spec-support';
import type { HostUsagePort } from '../application/overview/host-usage.port';
import { HostUsageRegistry } from '../application/overview/host-usage.registry';
import { presenceOf } from './host-rows.spec-support';

function usage(counts: Record<string, number>): HostUsagePort {
  return { countRunningSessions: vi.fn(async () => new Map(Object.entries(counts))) };
}

describe('HostUsageRegistry', () => {
  it('reads a host no contribution mentions as running nothing', async () => {
    const registry = new HostUsageRegistry();
    registry.register(usage({ a: 2 }));

    const overview = await registry.overview([
      presenceOf(testId('a')),
      presenceOf(testId('b'), false),
    ]);

    expect(overview).toEqual([
      { ...presenceOf(testId('a')), runningSessions: 2 },
      { ...presenceOf(testId('b'), false), runningSessions: 0 },
    ]);
  });

  it('answers with nothing running when no module contributed, rather than refusing', async () => {
    const [bare] = await new HostUsageRegistry().overview([presenceOf(testId('a'))]);

    expect(bare.runningSessions).toBe(0);
  });

  it('adds up what every contribution counts, so a second kind of work is not a rewrite', async () => {
    const registry = new HostUsageRegistry();
    registry.registerAll([usage({ a: 2 }), usage({ a: 1 })]);

    const [a] = await registry.overview([presenceOf(testId('a'))]);

    expect(a.runningSessions).toBe(3);
  });

  it('asks each contribution once for the whole list, not once per host', async () => {
    const registry = new HostUsageRegistry();
    const sessions = usage({});
    registry.register(sessions);

    await registry.overview([
      presenceOf(testId('a')),
      presenceOf(testId('b')),
      presenceOf(testId('c')),
    ]);

    expect(sessions.countRunningSessions).toHaveBeenCalledTimes(1);
    expect(sessions.countRunningSessions).toHaveBeenCalledWith(['a', 'b', 'c']);
  });

  it('asks nothing for an empty list', async () => {
    const registry = new HostUsageRegistry();
    const sessions = usage({});
    registry.register(sessions);

    expect(await registry.overview([])).toEqual([]);
    expect(sessions.countRunningSessions).not.toHaveBeenCalled();
  });
});
