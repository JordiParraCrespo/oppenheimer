import { Logger } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import type { ErrorDefinition } from '../../errors/app.error';
import { UpstreamLimiter } from '../upstream-limiter';

/**
 * The limiter is the one path an adapter's calls take, so what it pins is the
 * order: a call that waited for a slot still checks the pause, a refusal for
 * rate is the system's 429 whatever its status, and a spent budget stops the
 * next call before it is sent.
 */

const LIMITED: ErrorDefinition = { code: 'X_001', message: 'Slow down', httpStatus: 429 };
const OPTIONS = { maxInFlight: 1, maxQueued: 10, maxWaitMs: 1_000 };

function answer(status: number, headers: Record<string, string> = {}, body = '') {
  return {
    status,
    headers: { get: (name: string) => headers[name] ?? null },
    text: vi.fn(async () => body),
  };
}

describe('UpstreamLimiter', () => {
  it('refuses a call that waited for its slot once an earlier call was rate-limited', async () => {
    // The burst case: with one slot, the second call is already queued when the
    // first is refused. It must not be sent.
    const limiter = new UpstreamLimiter('Example', LIMITED, undefined, OPTIONS);
    const send = vi.fn().mockResolvedValueOnce(answer(429, { 'retry-after': '30' }));

    const first = limiter.exchange('app', send);
    const second = limiter.exchange('app', send);

    await expect(first).rejects.toMatchObject({ code: 'X_001', retryAfterSeconds: 30 });
    await expect(second).rejects.toMatchObject({ code: 'X_001' });
    expect(send).toHaveBeenCalledTimes(1);
  });

  it('takes the adapter’s reading of a refusal body, and pauses the bucket it names', async () => {
    const limiter = new UpstreamLimiter('Example', LIMITED, undefined, OPTIONS);
    const send = vi.fn().mockResolvedValue(answer(403, {}, '{"reason":"projectQuota"}'));

    await expect(
      limiter.exchange(['user:1', 'project'], send, (body) => ({
        limited: body.includes('projectQuota'),
        bucket: 'project',
      })),
    ).rejects.toMatchObject({ code: 'X_001' });

    // Another user shares the project bucket, so it is refused without a call.
    await expect(limiter.exchange(['user:2', 'project'], send)).rejects.toMatchObject({
      code: 'X_001',
    });
    expect(send).toHaveBeenCalledTimes(1);
  });

  it('hands back a refusal that is not about rate, with its body read once', async () => {
    const limiter = new UpstreamLimiter('Example', LIMITED, undefined, OPTIONS);
    const response = answer(404, {}, '{"message":"Not Found"}');

    await expect(limiter.exchange('app', async () => response)).resolves.toEqual({
      response,
      errorBody: '{"message":"Not Found"}',
    });
  });

  it('pauses after a success that spent the last call, and never reads a success body', async () => {
    const limiter = new UpstreamLimiter('Example', LIMITED, undefined, OPTIONS);
    const spent = answer(200, { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': '60' });
    const send = vi.fn().mockResolvedValue(spent);

    await expect(limiter.exchange('app', send)).resolves.toMatchObject({ errorBody: null });
    await expect(limiter.exchange('app', send)).rejects.toMatchObject({ code: 'X_001' });
    expect(send).toHaveBeenCalledTimes(1);
    expect(spent.text).not.toHaveBeenCalled();
  });

  it('answers the system’s 429 when too many calls are already waiting', async () => {
    const limiter = new UpstreamLimiter('Example', LIMITED, undefined, {
      ...OPTIONS,
      maxQueued: 0,
    });
    let release!: (value: ReturnType<typeof answer>) => void;
    const busy = limiter.exchange(
      'app',
      () => new Promise<ReturnType<typeof answer>>((resolve) => (release = resolve)),
    );

    await expect(limiter.exchange('app', async () => answer(200))).rejects.toMatchObject({
      code: 'X_001',
      cause: expect.any(Error),
    });
    release(answer(200));
    await busy;
  });

  // What breaks this: a bot working through a mailbox learning the limit only
  // from the provider's refusal, which providers count against us and escalate.
  it('refuses a call its bucket’s budget cannot hold without sending it, and pauses the bucket', async () => {
    const limiter = new UpstreamLimiter('Example', LIMITED, undefined, {
      ...OPTIONS,
      budget: { units: 10, windowMs: 3_600_000 },
    });
    const send = vi.fn().mockResolvedValue(answer(200));

    await limiter.exchange('user:1', send, undefined, 6);
    await expect(limiter.exchange('user:1', send, undefined, 6)).rejects.toMatchObject({
      code: 'X_001',
    });
    // Paused for the rest of the window, even for a call the budget would hold.
    await expect(limiter.exchange('user:1', send, undefined, 1)).rejects.toMatchObject({
      code: 'X_001',
    });
    // Another bucket spends from its own budget.
    await limiter.exchange('user:2', send, undefined, 6);
    expect(send).toHaveBeenCalledTimes(2);
  });

  it('spends a shared budget through the store, so every replica stops together', async () => {
    const counts = new Map<string, number>();
    const store = {
      get: async () => undefined,
      setMax: async (_key: string, value: number) => value,
      incrementBy: async (key: string, by: number) => {
        counts.set(key, (counts.get(key) ?? 0) + by);
        return counts.get(key) ?? 0;
      },
    };
    const options = { ...OPTIONS, budget: { units: 10, windowMs: 3_600_000 } };
    const send = vi.fn().mockResolvedValue(answer(200));

    await new UpstreamLimiter('Example', LIMITED, store, options).exchange(
      'user:1',
      send,
      undefined,
      6,
    );
    await expect(
      new UpstreamLimiter('Example', LIMITED, store, options).exchange(
        'user:1',
        send,
        undefined,
        6,
      ),
    ).rejects.toMatchObject({ code: 'X_001' });
    expect(send).toHaveBeenCalledTimes(1);
  });

  it('counts in this process, and says for which system, when the store cannot count', async () => {
    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    const store = {
      get: async () => undefined,
      setMax: async (_key: string, value: number) => value,
      incrementBy: async () => {
        throw new Error('redis down');
      },
    };
    const limiter = new UpstreamLimiter('Example', LIMITED, store, {
      ...OPTIONS,
      budget: { units: 10, windowMs: 3_600_000 },
    });
    const send = vi.fn().mockResolvedValue(answer(200));

    await limiter.exchange('user:1', send, undefined, 6);
    await expect(limiter.exchange('user:1', send, undefined, 6)).rejects.toMatchObject({
      code: 'X_001',
    });

    expect(warn).toHaveBeenCalledWith(
      expect.objectContaining({
        message: 'Could not count a shared upstream budget; counting in this process only',
        system: 'Example',
        bucket: 'user:1',
      }),
    );
    warn.mockRestore();
  });

  // What breaks this: a stopped turn's calls still taking a place in the queue and units of the budget.
  it('lets a cancelled call leave the queue at once, unsent and spending nothing', async () => {
    const limiter = new UpstreamLimiter('Example', LIMITED, undefined, {
      ...OPTIONS,
      maxQueued: 1,
      budget: { units: 2, windowMs: 3_600_000 },
    });
    let release!: (value: ReturnType<typeof answer>) => void;
    const busy = limiter.exchange(
      'app',
      () => new Promise<ReturnType<typeof answer>>((resolve) => (release = resolve)),
    );
    const turn = new AbortController();
    const send = vi.fn(async () => answer(200));
    const cancelled = limiter.exchange('app', send, undefined, 1, turn.signal);
    turn.abort(new Error('turn stopped'));
    await expect(cancelled).rejects.toThrow('turn stopped');

    // Its place is free for another caller while the first call still runs, and its unit unspent.
    const next = limiter.exchange('app', send);
    release(answer(200));
    await busy;
    await expect(next).resolves.toMatchObject({ errorBody: null });
    expect(send).toHaveBeenCalledTimes(1);
  });

  // What breaks this: a turn stopped while the store is asked for a pause still sending its call.
  it('sends nothing for a call cancelled while its pause is looked up, and frees the slot', async () => {
    const turn = new AbortController();
    const store = {
      get: async () => {
        turn.abort(new Error('turn stopped'));
        return undefined;
      },
      setMax: async (_key: string, value: number) => value,
      incrementBy: vi.fn(async (_key: string, by: number) => by),
    };
    const limiter = new UpstreamLimiter('Example', LIMITED, store, {
      ...OPTIONS,
      maxInFlight: 1,
      budget: { units: 2, windowMs: 3_600_000 },
    });
    const send = vi.fn(async () => answer(200));

    await expect(limiter.exchange('app', send, undefined, 1, turn.signal)).rejects.toThrow(
      'turn stopped',
    );
    expect(send).not.toHaveBeenCalled();
    expect(store.incrementBy).not.toHaveBeenCalled();

    await limiter.exchange('app', send);
    expect(send).toHaveBeenCalledTimes(1);
  });
});
