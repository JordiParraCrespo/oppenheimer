import { afterEach, describe, expect, it, type Mock, vi } from 'vitest';
import { queueFake } from '../../__tests__/store-fakes.spec-support';
import { configDefaults, configStub } from '../../config/__tests__/config-stub';
import { HostRetentionProcessor } from '../infrastructure/host-retention.processor';
import { hostMetadataRepositoryFake } from './hosts-ports.spec-support';

const { retention } = configDefaults();
const RETENTION_BATCH = retention.batchSize;
const config = configStub();

function processor(networks: number[], timeline: number[]) {
  const metadata = hostMetadataRepositoryFake({
    deleteNetworksUnseenSince: async () => networks.shift() ?? 0,
    deleteTimelineBefore: async () => timeline.shift() ?? 0,
  });
  const queue = queueFake({ upsertJobScheduler: vi.fn().mockResolvedValue(undefined) });
  return { metadata, queue, subject: new HostRetentionProcessor(metadata, queue, config) };
}

describe('HostRetentionProcessor', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
  });

  it('drains in batches until a batch comes back short', async () => {
    const { subject, metadata } = processor([RETENTION_BATCH, RETENTION_BATCH, 12], [3]);

    await expect(subject.process()).resolves.toEqual({
      networks: 2 * RETENTION_BATCH + 12,
      timeline: 3,
    });
    expect(metadata.deleteNetworksUnseenSince).toHaveBeenCalledTimes(3);
    expect(metadata.deleteTimelineBefore).toHaveBeenCalledTimes(1);
  });

  it('cuts networks and the timeline at their retention (90 and 180 days by default)', async () => {
    const { subject, metadata } = processor([], []);
    const before = Date.now();
    await subject.process();

    const [networkCutoff] = metadata.deleteNetworksUnseenSince.mock.calls[0];
    const [timelineCutoff] = metadata.deleteTimelineBefore.mock.calls[0];
    const days = (cutoff: Date) => Math.round((before - cutoff.getTime()) / 86_400_000);
    expect(days(networkCutoff)).toBe(retention.hostNetworkDays);
    expect(days(timelineCutoff)).toBe(retention.hostTimelineDays);
    // The defaults, as a deployment that sets nothing gets them.
    expect([retention.hostNetworkDays, retention.hostTimelineDays]).toEqual([90, 180]);
  });

  it('keeps the cutoffs it took at the start across batches while the clock moves, in elapsed days', async () => {
    // Madrid's clocks went forward inside both windows; elapsed days keep the UTC hour.
    vi.stubEnv('TZ', 'Europe/Madrid');
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-05-01T03:17:00.000Z') });
    const { subject, metadata } = processor([], []);
    const slowly = (rows: number) => async () => {
      vi.setSystemTime(Date.now() + 3_600_000);
      return rows;
    };
    metadata.deleteNetworksUnseenSince
      .mockImplementationOnce(slowly(RETENTION_BATCH))
      .mockImplementationOnce(slowly(1));
    metadata.deleteTimelineBefore
      .mockImplementationOnce(slowly(RETENTION_BATCH))
      .mockImplementationOnce(slowly(1));

    await subject.process();

    const cutoffs = (purge: Mock<(cutoff: Date, limit: number) => Promise<number>>) =>
      purge.mock.calls.map(([cutoff]) => cutoff.toISOString());
    expect(cutoffs(metadata.deleteNetworksUnseenSince)).toEqual([
      '2026-01-31T03:17:00.000Z',
      '2026-01-31T03:17:00.000Z',
    ]);
    expect(cutoffs(metadata.deleteTimelineBefore)).toEqual([
      '2025-11-02T03:17:00.000Z',
      '2025-11-02T03:17:00.000Z',
    ]);
  });

  it('schedules itself once, by id, so every replica upserts the same entry', async () => {
    const { subject, queue } = processor([], []);
    await subject.onApplicationBootstrap();
    expect(queue.upsertJobScheduler).toHaveBeenCalledWith(
      'host-retention-daily',
      expect.objectContaining({ pattern: '17 3 * * *' }),
      { name: 'purge' },
    );
  });
});
