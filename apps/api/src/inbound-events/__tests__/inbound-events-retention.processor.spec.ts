/**
 * The hub's clocks: one cutoff per purge for each table, in elapsed 24-hour
 * days before the run started, held across every batch even while the clock
 * moves; and one sweep reading both its bounds from the same instant. What
 * breaks it: a cutoff read per batch, or counted in calendar days. Which rows
 * a cutoff deletes is `inbound-events.integration.spec.ts`.
 */
import { Duration, FakeClock, Time } from '@oppenheimer/backend-core';
import { Job } from 'bullmq';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { commandBusFake } from '../../__tests__/nest-fakes.spec-support';
import { queueFake } from '../../__tests__/store-fakes.spec-support';
import { configDefaults, configStub } from '../../config/__tests__/config-stub';
import type { RestageUnprocessedDeliveriesCommand } from '../commands/restage-unprocessed-deliveries/restage-unprocessed-deliveries.command';
import { RestageUnprocessedDeliveriesCommandHandler } from '../commands/restage-unprocessed-deliveries/restage-unprocessed-deliveries.command-handler';
import { InboundEventsProcessor } from '../infrastructure/inbound-events.processor';
import { inboundEventRepositoryFake } from './inbound-events-ports.spec-support';

const STARTED = Time.fromDate(new Date('2026-03-30T04:23:00.000Z'));
const clock = new FakeClock(STARTED);
const BATCH = configDefaults().retention.batchSize;

/** A batch that takes an hour of the clock, then deletes `rows`. */
const slowly = (rows: number) => async () => {
  clock.advance(Duration.hours(1));
  return rows;
};

function processor() {
  const store = inboundEventRepositoryFake({
    deleteDeliveriesBefore: async () => 0,
    deleteEventsBefore: async () => 0,
    restageUnprocessed: async () => ({ restaged: 3, abandoned: 1 }),
  });
  const queue = queueFake({});
  const sweep = new RestageUnprocessedDeliveriesCommandHandler(store);
  const bus = commandBusFake((command: RestageUnprocessedDeliveriesCommand) =>
    sweep.execute(command),
  );
  const subject = new InboundEventsProcessor(bus, store, queue, configStub(), clock);
  return { store, run: (name: string) => subject.process(new Job(queue, name, {})) };
}

describe('InboundEventsProcessor', () => {
  beforeEach(() => {
    // Madrid's clocks went forward on 29 March 2026, inside both windows.
    vi.stubEnv('TZ', 'Europe/Madrid');
    clock.set(STARTED);
  });

  afterEach(() => {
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

    await expect(run('sweep')).resolves.toEqual({ restaged: 3, abandoned: 1 });

    expect(store.restageUnprocessed).toHaveBeenCalledWith(
      new Date('2026-03-30T04:08:00.000Z'),
      new Date('2026-03-29T04:23:00.000Z'),
      500,
    );
  });
});
