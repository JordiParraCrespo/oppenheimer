/**
 * The hub's clocks: one cutoff per purge for each table, in elapsed 24-hour
 * days before the run started, held across every batch even while the clock
 * moves; and one sweep reading both its bounds from the same instant. What
 * breaks it: a cutoff read per batch, or counted in calendar days. Which rows
 * a cutoff deletes is `inbound-events.integration.spec.ts`.
 */
import type { CommandBus } from '@nestjs/cqrs';
import type { Job, Queue } from 'bullmq';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { configDefaults, configStub } from '../../config/__tests__/config-stub';
import type { InboundEventRepositoryPort } from '../database/inbound-event.repository.port';
import { InboundEventsProcessor } from '../infrastructure/inbound-events.processor';

const BATCH = configDefaults().retention.batchSize;

/** A batch that takes an hour of wall clock, then deletes `rows`. */
const slowly = (rows: number) => async () => {
  vi.setSystemTime(Date.now() + 3_600_000);
  return rows;
};

function processor() {
  const store = {
    deleteDeliveriesBefore: vi.fn(async (_cutoff: Date, _limit: number) => 0),
    deleteEventsBefore: vi.fn(async (_cutoff: Date, _limit: number) => 0),
    restageUnprocessed: vi.fn(async (_stale: Date, _abandoned: Date, _limit: number) => 0),
  };
  const subject = new InboundEventsProcessor(
    {} as CommandBus,
    store as unknown as InboundEventRepositoryPort,
    {} as Queue,
    configStub(),
  );
  return { store, run: (name: string) => subject.process({ name, data: {} } as Job) };
}

describe('InboundEventsProcessor', () => {
  beforeEach(() => {
    // Madrid's clocks went forward on 29 March 2026, inside both windows.
    vi.stubEnv('TZ', 'Europe/Madrid');
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-03-30T04:23:00.000Z') });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
  });

  it('purges every batch at the cutoffs it took when it started', async () => {
    const { store, run } = processor();
    store.deleteDeliveriesBefore
      .mockImplementationOnce(slowly(BATCH))
      .mockImplementationOnce(slowly(2));
    store.deleteEventsBefore
      .mockImplementationOnce(slowly(BATCH))
      .mockImplementationOnce(slowly(1));

    await expect(run('purge')).resolves.toEqual({ deliveries: BATCH + 2, events: BATCH + 1 });

    const cutoffs = (purge: typeof store.deleteEventsBefore) =>
      purge.mock.calls.map(([cutoff]) => cutoff.toISOString());
    expect(cutoffs(store.deleteEventsBefore)).toEqual([
      '2026-02-28T04:23:00.000Z',
      '2026-02-28T04:23:00.000Z',
    ]);
    const deliveries = cutoffs(store.deleteDeliveriesBefore);
    expect(deliveries).toHaveLength(2);
    expect(new Set(deliveries).size).toBe(1);
    expect(deliveries[0]).toMatch(/T04:23:00\.000Z$/);
  });

  it('sweeps deliveries between fifteen minutes and a day old, both from one instant', async () => {
    const { store, run } = processor();

    await run('sweep');

    expect(store.restageUnprocessed).toHaveBeenCalledWith(
      new Date('2026-03-30T04:08:00.000Z'),
      new Date('2026-03-29T04:23:00.000Z'),
      expect.any(Number),
    );
  });
});
