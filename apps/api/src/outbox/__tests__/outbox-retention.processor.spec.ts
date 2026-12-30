/**
 * The nightly outbox purge: one cutoff per run, `retention.outboxDays` of
 * elapsed 24-hour days before the run started, held across every batch even
 * while the clock moves; batches of `retention.batchSize` until one comes back
 * short; the rows summed and logged; a failed batch failing the run. Which
 * rows a cutoff deletes (delivered only, never `pending` or `failed`) is
 * `outbox.integration.spec.ts`.
 */

import { Logger } from '@nestjs/common';
import { Duration, FakeClock, Time } from '@oppenheimer/backend-core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { outboxServiceFake } from '../../__tests__/platform-fakes.spec-support';
import { queueFake } from '../../__tests__/store-fakes.spec-support';
import { configDefaults, configStub } from '../../config/__tests__/config-stub';
import { OutboxRetentionProcessor } from '../infrastructure/outbox-retention.processor';

const { retention } = configDefaults();
const OUTBOX_RETENTION_DAYS = retention.outboxDays;
const OUTBOX_RETENTION_BATCH = retention.batchSize;
const config = configStub();

// Madrid's clocks go forward at 01:00 UTC on 29 March 2026, so a run at 02:30
// UTC that day has the change inside its 7-day window. Run in that zone, a
// cutoff counted in calendar days lands at 03:30 UTC, an hour after the
// elapsed one.
const ZONE = 'Europe/Madrid';
const RUN_STARTED = Time.fromDate(new Date('2026-03-29T02:30:00.000Z'));
const EXPECTED_CUTOFF = RUN_STARTED.subtract(Duration.days(OUTBOX_RETENTION_DAYS)).toDate();

function processor() {
  const outbox = outboxServiceFake({
    deleteProcessedBefore: vi.fn(async () => 0),
  });
  const queue = queueFake({ upsertJobScheduler: vi.fn(async () => undefined) });
  const clock = new FakeClock(RUN_STARTED);
  /** A batch that takes an hour of wall clock, then deletes `rows`. */
  const slowBatch = (rows: number) => async () => {
    clock.advance(Duration.hours(1));
    return rows;
  };
  const subject = new OutboxRetentionProcessor(outbox, queue, config, clock);
  return { outbox, queue, slowBatch, subject };
}

describe('OutboxRetentionProcessor', () => {
  beforeEach(() => {
    vi.stubEnv('TZ', ZONE);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  it('keeps the cutoff it took at the start across batches while the clock moves, and logs the total', async () => {
    const log = vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    const { subject, outbox, slowBatch } = processor();
    // A full batch, then a short one: `purgeInBatches` runs a second
    // statement. A cutoff read per batch would move an hour between them.
    vi.mocked(outbox.deleteProcessedBefore)
      .mockImplementationOnce(slowBatch(OUTBOX_RETENTION_BATCH))
      .mockImplementationOnce(slowBatch(3));

    const rows = await subject.process();

    const calls = vi.mocked(outbox.deleteProcessedBefore).mock.calls;
    expect(calls).toEqual([
      [EXPECTED_CUTOFF, OUTBOX_RETENTION_BATCH],
      [EXPECTED_CUTOFF, OUTBOX_RETENTION_BATCH],
    ]);
    expect(calls[0][0].toISOString()).toBe('2026-03-22T02:30:00.000Z');
    expect(rows).toBe(OUTBOX_RETENTION_BATCH + 3);
    expect(log).toHaveBeenCalledWith({
      message: 'outbox retention ran',
      rows: OUTBOX_RETENTION_BATCH + 3,
    });
  });

  it('fails the run with the batch error, after the batches before it, and logs no total', async () => {
    const log = vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    const { subject, outbox, slowBatch } = processor();
    const failure = new Error('deadlock detected');
    vi.mocked(outbox.deleteProcessedBefore)
      .mockImplementationOnce(slowBatch(OUTBOX_RETENTION_BATCH))
      .mockRejectedValueOnce(failure);

    await expect(subject.process()).rejects.toBe(failure);

    expect(vi.mocked(outbox.deleteProcessedBefore).mock.calls).toEqual([
      [EXPECTED_CUTOFF, OUTBOX_RETENTION_BATCH],
      [EXPECTED_CUTOFF, OUTBOX_RETENTION_BATCH],
    ]);
    expect(log).not.toHaveBeenCalled();
  });

  it('schedules itself once, by id, so every replica upserts the same entry', async () => {
    const { subject, queue } = processor();
    await subject.onApplicationBootstrap();
    expect(queue.upsertJobScheduler).toHaveBeenCalledWith(
      'outbox-retention-daily',
      { pattern: '53 4 * * *', tz: 'UTC' },
      { name: 'purge' },
    );
  });
});
