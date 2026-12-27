import { EventEmitter2 } from '@nestjs/event-emitter';
import { Test } from '@nestjs/testing';
import type { OutboxMessageRecord } from '@oppenheimer/backend-ddd';
import type { Queue } from 'bullmq';
import { describe, expect, it, vi } from 'vitest';
import { outboxServiceFake } from '../../__tests__/platform-fakes.spec-support';
import { queueFake } from '../../__tests__/store-fakes.spec-support';
import { OutboxRelayService } from '../infrastructure/outbox-relay.adapter';

/**
 * How the relay delivers a claimed row: a `queue` row to the queue its topic
 * names, under the row's id as the job id, and an unknown topic as a failed
 * delivery (which the relay retries and parks). Which queues it holds is
 * `QueueModule`'s, proven in `queue-registration.spec.ts`; claiming, leases and
 * retries are `OutboxRelay`'s, proven in `outbox.integration.spec.ts`.
 */
describe('OutboxRelayService delivery', () => {
  const ROW: OutboxMessageRecord = {
    id: 'row-1',
    channel: 'queue',
    topic: null,
    eventName: 'run',
    aggregateId: null,
    payload: { a: 1 },
    reason: 'a job this spec delivers',
    status: 'pending',
    attempts: 1,
    availableAt: new Date(0),
    lockedBy: null,
    lockedUntil: null,
    lastError: null,
    correlationId: null,
    createdAt: new Date(0),
    processedAt: null,
  };

  function relayWith(
    queues: ReadonlyMap<string, Queue>,
    onePending: ReadonlySet<string> = new Set(),
  ) {
    const emitter = new EventEmitter2();
    vi.spyOn(emitter, 'emitAsync').mockResolvedValue([]);
    let drain: (() => Promise<unknown>) | undefined;
    const claimed: OutboxMessageRecord[] = [];
    const outbox = outboxServiceFake({
      registerDrainer: (drainer) => {
        drain = drainer;
      },
      claim: async () => claimed.splice(0),
      markProcessed: async (ids) => [...ids],
      markFailed: async () => {},
    });
    const relay = new OutboxRelayService(outbox, emitter, queues, onePending);
    /** Claims `message` and delivers it, rejecting with the reason it was marked failed. */
    const publish = async (message: Partial<OutboxMessageRecord>) => {
      claimed.push({ ...ROW, ...message });
      relay.onApplicationBootstrap();
      const delivered = await drain?.();
      await relay.beforeApplicationShutdown();
      const failure = outbox.markFailed.mock.lastCall;
      if (failure) throw new Error(failure[1]);
      expect(delivered).toBe(1);
    };
    return { emitter, publish };
  }

  it('adds a queue row to the queue its topic names, keyed by the row id', async () => {
    const queue = queueFake({ add: vi.fn(async () => undefined) });
    const { publish } = relayWith(new Map([['bot-turns', queue]]));

    await publish({ topic: 'bot-turns' });

    expect(queue.add).toHaveBeenCalledWith('run', { a: 1 }, { jobId: 'row-1' });
  });

  // Regression: every turn past the summary threshold staged its own row, and
  // each became its own job, so one rate-limited bot held a pile of delayed
  // summaries that all woke at the reset and were refused again.
  it('adds a row of a one-pending-per-aggregate queue deduplicated on its queue, job and aggregate', async () => {
    const queue = queueFake({ add: vi.fn(async () => undefined) });
    const { publish } = relayWith(new Map([['bot-summaries', queue]]), new Set(['bot-summaries']));

    await publish({ topic: 'bot-summaries', eventName: 'fold', aggregateId: 'bot-1' });

    expect(queue.add).toHaveBeenCalledWith(
      'fold',
      { a: 1 },
      {
        jobId: 'row-1',
        deduplication: { id: 'bot-summaries:fold:bot-1', keepLastIfActive: true },
      },
    );
  });

  it('adds a row with no aggregate, or of any other queue, by its row id alone', async () => {
    const summaries = queueFake({ add: vi.fn(async () => undefined) });
    const turns = queueFake({ add: vi.fn(async () => undefined) });
    const { publish } = relayWith(
      new Map([
        ['bot-summaries', summaries],
        ['bot-turns', turns],
      ]),
      new Set(['bot-summaries']),
    );

    await publish({ topic: 'bot-summaries', aggregateId: null });
    await publish({ topic: 'bot-turns', aggregateId: 'bot-1' });

    expect(summaries.add).toHaveBeenCalledWith('run', { a: 1 }, { jobId: 'row-1' });
    expect(turns.add).toHaveBeenCalledWith('run', { a: 1 }, { jobId: 'row-1' });
  });

  it('fails the delivery of a topic no queue was registered for', async () => {
    const { publish, emitter } = relayWith(new Map());

    await expect(publish({ topic: 'nowhere' })).rejects.toThrow(/nowhere/);
    expect(emitter.emitAsync).not.toHaveBeenCalled();
  });

  it('emits an event row on the bus under its event name', async () => {
    const { publish, emitter } = relayWith(new Map());

    await publish({ channel: 'event', eventName: 'TaskMovedDomainEvent', topic: null });

    expect(emitter.emitAsync).toHaveBeenCalledWith('TaskMovedDomainEvent', { a: 1 });
  });

  // Regression: the relay stopped in the phase that closes the queues, so the
  // rows it held failed on a closed queue.
  it('delivers the batch it holds before anything it delivers to is closed', async () => {
    const steps: string[] = [];
    const queue = queueFake({
      add: vi.fn(async () => {
        steps.push('added');
      }),
    });
    const claimed = [{ ...ROW, topic: 'bot-turns' }];
    let drain: (() => Promise<unknown>) | undefined;
    const outbox = outboxServiceFake({
      registerDrainer: (drainer) => {
        drain = drainer;
      },
      claim: async () => claimed.splice(0),
      markProcessed: async (ids) => {
        steps.push('marked');
        return [...ids];
      },
    });
    const moduleRef = await Test.createTestingModule({
      providers: [
        {
          provide: OutboxRelayService,
          useValue: new OutboxRelayService(
            outbox,
            new EventEmitter2(),
            new Map([['bot-turns', queue]]),
            new Set(),
          ),
        },
        {
          provide: 'QUEUES',
          useValue: { onApplicationShutdown: () => steps.push('queues closed') },
        },
      ],
    }).compile();
    await moduleRef.init();

    void drain?.();
    await moduleRef.close();

    expect(steps).toEqual(['added', 'marked', 'queues closed']);
  });
});
