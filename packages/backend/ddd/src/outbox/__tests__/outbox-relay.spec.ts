import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { dataSourceFake } from '../../__tests__/typeorm-fakes.spec-support';
import { OutboxService } from '../outbox.service';
import type { OutboxMessageRecord } from '../outbox-message';
import { OutboxRelay } from '../outbox-relay';

/** The claim/mark SQL itself is exercised by the integration suite against a real Postgres. */
describe('OutboxRelay', () => {
  const message = (overrides: Partial<OutboxMessageRecord> = {}): OutboxMessageRecord => ({
    id: 'msg-1',
    channel: 'event',
    topic: null,
    eventName: 'SomethingHappenedDomainEvent',
    aggregateId: 'agg-1',
    payload: { aggregateId: 'agg-1' },
    reason: 'test row',
    status: 'pending',
    attempts: 1,
    availableAt: new Date(),
    lockedBy: null,
    lockedUntil: null,
    lastError: null,
    correlationId: null,
    createdAt: new Date(),
    processedAt: null,
    ...overrides,
  });

  /** The service with nothing due, whose marks and renewals keep every row they are given. */
  const emptyOutbox = () =>
    Object.assign(new OutboxService(dataSourceFake({})), {
      claim: vi.fn<OutboxService['claim']>(async () => []),
      markProcessed: vi.fn<OutboxService['markProcessed']>(async (ids) => [...ids]),
      markFailed: vi.fn<OutboxService['markFailed']>(async () => {}),
      extendLease: vi.fn<OutboxService['extendLease']>(async (_owner, ids) => [...ids]),
      registerDrainer: vi.fn<OutboxService['registerDrainer']>(),
    });
  let outbox: ReturnType<typeof emptyOutbox>;

  beforeEach(() => {
    outbox = emptyOutbox();
  });

  const relayWith = (publisher: (m: OutboxMessageRecord) => Promise<void>) =>
    new OutboxRelay(outbox, publisher, {
      owner: 'test:1',
    });

  it('publishes each claimed row and marks it processed', async () => {
    const rows = [message({ id: 'a' }), message({ id: 'b' })];
    outbox.claim.mockResolvedValueOnce(rows).mockResolvedValue([]);
    const published: string[] = [];
    const relay = relayWith(async (m) => {
      published.push(m.id);
    });

    const delivered = await relay.drainOnce();

    expect(delivered).toBe(2);
    expect(published).toEqual(['a', 'b']);
    expect(outbox.markProcessed).toHaveBeenCalledTimes(1);
    expect(outbox.markProcessed).toHaveBeenCalledWith(['a', 'b'], 'test:1');
    expect(outbox.markFailed).not.toHaveBeenCalled();
  });

  it('publishes the rows of a batch concurrently, and marks the batch once all settle', async () => {
    const rows = [message({ id: 'a' }), message({ id: 'b' }), message({ id: 'c' })];
    outbox.claim.mockResolvedValueOnce(rows).mockResolvedValue([]);
    const started: string[] = [];
    const releases: Array<() => void> = [];
    const relay = relayWith(async (m) => {
      started.push(m.id);
      await new Promise<void>((resolve) => releases.push(resolve));
      if (m.id === 'b') throw new Error('listener failed');
    });

    const drain = relay.drainOnce();
    await new Promise((resolve) => setTimeout(resolve, 0));
    // Every row is in flight before any of them finished.
    expect(started).toEqual(['a', 'b', 'c']);
    expect(outbox.markProcessed).not.toHaveBeenCalled();

    for (const release of releases.reverse()) release();
    await expect(drain).resolves.toBe(2);
    expect(outbox.markFailed).toHaveBeenCalledWith(rows[1], 'listener failed');
    expect(outbox.markProcessed).toHaveBeenCalledTimes(1);
    expect([...outbox.markProcessed.mock.calls[0][0]].sort()).toEqual(['a', 'c']);
  });

  it('marks a failed row failed alone and the rest of the batch processed in one call', async () => {
    const rows = [message({ id: 'a' }), message({ id: 'bad' }), message({ id: 'c' })];
    outbox.claim.mockResolvedValueOnce(rows).mockResolvedValue([]);
    const relay = relayWith(async (m) => {
      if (m.id === 'bad') throw new Error('listener threw');
    });

    await expect(relay.drainOnce()).resolves.toBe(2);

    expect(outbox.markFailed).toHaveBeenCalledTimes(1);
    expect(outbox.markFailed).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'bad' }),
      'listener threw',
    );
    expect(outbox.markProcessed).toHaveBeenCalledTimes(1);
    expect(outbox.markProcessed).toHaveBeenCalledWith(['a', 'c'], 'test:1');
  });

  it('does not count a row whose lease was lost mid-delivery', async () => {
    const rows = [message({ id: 'a' }), message({ id: 'stolen' }), message({ id: 'c' })];
    outbox.claim.mockResolvedValueOnce(rows).mockResolvedValue([]);
    // Another relay claimed `stolen` while it was delivered: the fenced mark
    // leaves it alone and does not return it.
    outbox.markProcessed.mockImplementationOnce(async (ids) => ids.filter((id) => id !== 'stolen'));
    const relay = relayWith(async () => {});

    await expect(relay.drainOnce()).resolves.toBe(2);
    expect(outbox.markProcessed).toHaveBeenCalledWith(['a', 'stolen', 'c'], 'test:1');
  });

  it('stops the drain when the batch cannot be marked, leaving the leases to lapse', async () => {
    const full = Array.from({ length: 20 }, (_, i) => message({ id: `full-${i}` }));
    outbox.claim.mockResolvedValueOnce(full).mockResolvedValue([]);
    outbox.markProcessed.mockRejectedValueOnce(new Error('connection reset'));
    const relay = relayWith(async () => {});

    await expect(relay.drainOnce()).resolves.toBe(0);
    expect(outbox.claim).toHaveBeenCalledTimes(1);
  });

  it('keeps claiming until a batch comes back short', async () => {
    const full = Array.from({ length: 20 }, (_, i) => message({ id: `full-${i}` }));
    const short = [message({ id: 'last' })];
    outbox.claim.mockResolvedValueOnce(full).mockResolvedValueOnce(short);
    const relay = relayWith(async () => {});

    const delivered = await relay.drainOnce();

    expect(delivered).toBe(21);
    expect(outbox.claim).toHaveBeenCalledTimes(2);
  });

  it('survives a claim failure (database briefly unreachable)', async () => {
    outbox.claim.mockRejectedValueOnce(new Error('connection refused'));
    const relay = relayWith(async () => {});

    await expect(relay.drainOnce()).resolves.toBe(0);
  });

  it('runs one drain at a time instead of interleaving them', async () => {
    const order: string[] = [];
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    outbox.claim
      .mockImplementationOnce(async () => {
        order.push('claim-1');
        await gate;
        return [];
      })
      .mockImplementationOnce(async () => {
        order.push('claim-2');
        return [];
      });
    const relay = relayWith(async () => {});

    const first = relay.drainOnce();
    const second = relay.drainOnce();
    // Let the first drain reach its claim; the second must not claim until
    // the first finished.
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(order).toEqual(['claim-1']);
    release();
    await Promise.all([first, second]);
    expect(order).toEqual(['claim-1', 'claim-2']);
  });

  it('does not deadlock when a delivery wakes the relay, and delivers what it staged', async () => {
    // An event handler that dispatches a command whose repository stages the
    // next job and wakes the relay: that wake runs inside the drain it waits on.
    outbox.claim
      .mockResolvedValueOnce([message({ id: 'event' })])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([message({ id: 'job', channel: 'queue' })])
      .mockResolvedValue([]);
    const published: string[] = [];
    let nested: Promise<number> | undefined;
    const relay = relayWith(async (m) => {
      published.push(m.id);
      if (m.id === 'event') {
        nested = relay.drainOnce();
        await nested;
      }
    });

    await relay.drainOnce();
    await expect(nested).resolves.toBe(0);
    // The queued pass picks up the staged job; a later wake waits for it.
    await relay.drainOnce();
    expect(published).toEqual(['event', 'job']);
  });

  it("a drain asked for by a handler's detached work after its delivery ended still waits", async () => {
    outbox.claim.mockResolvedValueOnce([message({ id: 'event' })]).mockResolvedValue([]);
    let detached: Promise<number> | undefined;
    const relay = relayWith(async () => {
      // Unawaited: runs after the publisher has returned.
      detached = new Promise<number>((resolve) => setTimeout(() => resolve(relay.drainOnce()), 0));
    });

    await relay.drainOnce();
    // Not inside a delivery any more, so this is a real drain, not an early 0.
    outbox.claim.mockResolvedValueOnce([message({ id: 'late' })]);
    await expect(detached).resolves.toBe(1);
  });

  it('collapses the requests made during a drain into one more pass', async () => {
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const passes: string[] = [];
    outbox.claim
      .mockImplementationOnce(async () => {
        passes.push('pass-1');
        await gate;
        return [];
      })
      .mockImplementation(async () => {
        passes.push('pass-2');
        return [];
      });
    const relay = relayWith(async () => {});

    const first = relay.requestDrain();
    await new Promise((resolve) => setTimeout(resolve, 0));
    const during = Array.from({ length: 5 }, () => relay.requestDrain());
    release();
    await Promise.all([first, ...during]);

    expect(passes).toEqual(['pass-1', 'pass-2']);
    // Idle again: the next request starts a new drain.
    await relay.requestDrain();
    expect(outbox.claim).toHaveBeenCalledTimes(3);
  });

  it('a wake does not wait for a slow publisher', async () => {
    let release: () => void = () => {};
    const slow = new Promise<void>((resolve) => {
      release = resolve;
    });
    const service = new OutboxService(dataSourceFake({}));
    vi.spyOn(service, 'claim')
      .mockResolvedValueOnce([message({ id: 'slow' })])
      .mockResolvedValue([]);
    const markProcessed = vi.spyOn(service, 'markProcessed').mockResolvedValue(['slow']);
    const relay = new OutboxRelay(service, () => slow, { owner: 'test:1' });
    relay.start();

    // The first wake starts a drain that blocks on the publisher; the second
    // lands while it runs. Neither waits for it.
    expect(service.wake()).toBeUndefined();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(service.wake()).toBeUndefined();
    expect(markProcessed).not.toHaveBeenCalled();

    release();
    await relay.stop();
    expect(markProcessed).toHaveBeenCalledWith(['slow'], 'test:1');
  });

  it('stop() waits for the running drain', async () => {
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    outbox.claim.mockResolvedValueOnce([message({ id: 'a' })]).mockResolvedValue([]);
    const relay = relayWith(() => gate);
    void relay.requestDrain();
    await new Promise((resolve) => setTimeout(resolve, 0));

    let stopped = false;
    const stopping = relay.stop().then(() => {
      stopped = true;
    });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(stopped).toBe(false);

    release();
    await stopping;
    expect(outbox.markProcessed).toHaveBeenCalledWith(['a'], 'test:1');
  });

  // Regression: a stop drained the whole backlog first, however long that took.
  it('stop() ends the drain after the batch being delivered, whatever is still due', async () => {
    const service = new OutboxService(dataSourceFake({}));
    const batch = (name: string) => [message({ id: `${name}-1` }), message({ id: `${name}-2` })];
    const claim = vi
      .spyOn(service, 'claim')
      .mockResolvedValueOnce(batch('first'))
      .mockResolvedValue(batch('next'));
    const markProcessed = vi
      .spyOn(service, 'markProcessed')
      .mockImplementation(async (ids) => [...ids]);
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const relay = new OutboxRelay(service, () => gate, { owner: 'test:1', batchSize: 2 });
    relay.start();
    service.wake();
    await vi.waitFor(() => expect(claim).toHaveBeenCalled());
    // A wake that landed meanwhile asked for one more pass; it is not owed one.
    service.wake();

    const stopping = relay.stop();
    release();
    await stopping;

    expect(markProcessed.mock.calls).toEqual([[['first-1', 'first-2'], 'test:1']]);
    expect(claim).toHaveBeenCalledTimes(1);
    await expect(relay.requestDrain()).resolves.toBe(0);
    expect(claim).toHaveBeenCalledTimes(1);
  });

  it('drains on a wake once started, and no longer once stopped', async () => {
    const service = new OutboxService(dataSourceFake({}));
    const claim = vi.spyOn(service, 'claim').mockResolvedValue([]);
    const relay = new OutboxRelay(service, async () => {}, { owner: 'test:1' });

    service.wake();
    expect(claim).not.toHaveBeenCalled();

    relay.start();
    service.wake();
    await vi.waitFor(() => expect(claim).toHaveBeenCalled());

    await relay.stop();
    const claims = claim.mock.calls.length;
    // Stopping unregisters the drainer, so a wake no longer reaches the relay at
    // all; fake timers flush anything a wake could have scheduled for later.
    const requestDrain = vi.spyOn(relay, 'requestDrain');
    vi.useFakeTimers();
    try {
      service.wake();
      await vi.runAllTimersAsync();
    } finally {
      vi.useRealTimers();
    }
    expect(requestDrain).not.toHaveBeenCalled();
    expect(claim).toHaveBeenCalledTimes(claims);
  });

  describe('the lease heartbeat', () => {
    afterEach(() => {
      vi.useRealTimers();
    });

    /** A publisher that blocks until `release()`, and the relay around it. */
    const slowRelay = (options: { leaseMs?: number; heartbeatMs?: number } = {}) => {
      let release: () => void = () => {};
      const gate = new Promise<void>((resolve) => {
        release = resolve;
      });
      const logger = { warn: vi.fn() };
      const relay = new OutboxRelay(
        outbox,
        (m) => (m.id === 'bad' ? Promise.reject(new Error('listener threw')) : gate),
        { owner: 'test:1', logger, ...options },
      );
      return { relay, release: () => release(), logger };
    };

    it('renews the batch lease while a slow publisher runs, and stops after', async () => {
      vi.useFakeTimers();
      outbox.claim.mockResolvedValueOnce([message({ id: 'a' })]).mockResolvedValue([]);
      const { relay, release } = slowRelay({ leaseMs: 3_000 });
      const drain = relay.requestDrain();

      // Every leaseMs / 3 by default.
      await vi.advanceTimersByTimeAsync(3_500);
      expect(outbox.extendLease).toHaveBeenCalledTimes(3);
      expect(outbox.extendLease).toHaveBeenLastCalledWith('test:1', ['a'], 3_000);

      release();
      await drain;
      await vi.advanceTimersByTimeAsync(10_000);
      expect(outbox.extendLease).toHaveBeenCalledTimes(3);
      expect(outbox.markProcessed).toHaveBeenCalledWith(['a'], 'test:1');
    });

    it('stops renewing a row once it is marked failed', async () => {
      vi.useFakeTimers();
      outbox.claim
        .mockResolvedValueOnce([message({ id: 'bad' }), message({ id: 'slow' })])
        .mockResolvedValue([]);
      const { relay, release } = slowRelay({ leaseMs: 900, heartbeatMs: 300 });
      const drain = relay.requestDrain();

      await vi.advanceTimersByTimeAsync(300);
      expect(outbox.extendLease).toHaveBeenLastCalledWith('test:1', ['slow'], 900);

      release();
      await drain;
    });

    it('warns once for a delivery that failed, by its row and what caused it, never its payload', async () => {
      outbox.claim
        .mockResolvedValueOnce([
          message({ id: 'bad', correlationId: 'req-1', payload: { email: 'ana@example.com' } }),
        ])
        .mockResolvedValue([]);
      const { relay, logger } = slowRelay();

      await relay.requestDrain();

      expect(logger.warn.mock.calls).toStrictEqual([
        [
          {
            message: 'Outbox delivery failed',
            eventName: message({ id: 'bad' }).eventName,
            rowId: 'bad',
            correlationId: 'req-1',
            error: 'listener threw',
          },
        ],
      ]);
    });

    it('logs a failure without the value it quotes, and keeps the whole reason on the row', async () => {
      const quoted = 'invalid input syntax for type uuid: "payroll for Ana"';
      const fault = Object.assign(new Error(quoted), { code: '22P02', severity: 'ERROR' });
      outbox.claim.mockResolvedValueOnce([message({ id: 'bad' })]).mockResolvedValue([]);
      const logger = { warn: vi.fn() };
      const relay = new OutboxRelay(outbox, vi.fn().mockRejectedValue(fault), {
        owner: 'test:1',
        logger,
      });
      await relay.requestDrain();

      expect(logger.warn.mock.calls).toEqual([
        [expect.objectContaining({ rowId: 'bad', error: 'database error 22P02' })],
      ]);
      expect(outbox.markFailed).toHaveBeenCalledWith(expect.anything(), quoted);
    });

    it('logs a row whose lease was lost and stops renewing it', async () => {
      vi.useFakeTimers();
      outbox.claim
        .mockResolvedValueOnce([message({ id: 'a' }), message({ id: 'b' })])
        .mockResolvedValue([]);
      outbox.extendLease.mockResolvedValueOnce(['a']);
      const { relay, release, logger } = slowRelay({ leaseMs: 900, heartbeatMs: 300 });
      const drain = relay.requestDrain();

      await vi.advanceTimersByTimeAsync(600);
      expect(logger.warn).toHaveBeenCalledWith({
        message: 'Outbox lease lost on rows still being delivered',
        rowIds: ['b'],
      });
      expect(outbox.extendLease).toHaveBeenLastCalledWith('test:1', ['a'], 900);

      release();
      await drain;
    });

    it('keeps delivering when a renewal fails', async () => {
      vi.useFakeTimers();
      outbox.claim.mockResolvedValueOnce([message({ id: 'a' })]).mockResolvedValue([]);
      outbox.extendLease.mockRejectedValueOnce(new Error('connection reset'));
      const { relay, release, logger } = slowRelay({ leaseMs: 900, heartbeatMs: 300 });
      const drain = relay.requestDrain();

      await vi.advanceTimersByTimeAsync(600);
      expect(logger.warn).toHaveBeenCalledWith({
        message: 'Outbox lease renewal failed',
        error: 'connection reset',
      });
      expect(outbox.extendLease).toHaveBeenCalledTimes(2);

      release();
      await expect(drain).resolves.toBe(1);
    });
  });
});
