import { EventEmitter } from 'node:events';
import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { afterEach, beforeEach, describe, expect, it, type Mock, vi } from 'vitest';
import { redisFake } from '../../__tests__/store-fakes.spec-support';
import { RedisPubSubAdapter } from '../infrastructure/redis-pub-sub.adapter';

/**
 * The live streams' one subscriber connection per replica: a channel
 * subscribed once and dropped with its last listener, a later listener
 * waiting for the `SUBSCRIBE` in flight, JSON parsed once and the rest
 * dropped, every subscription told once when the connection closes, a new
 * connection once the old one has ended, and one subscriber's fault kept from
 * the others. The same over a real connection cut by Redis is
 * `redis-pub-sub.integration.spec.ts`. What each stream passes on is
 * its adapter's spec (`redis-workspace-events.adapter.spec.ts`).
 */
interface SubscriberConnection {
  subscribe: Mock<(channel: string) => Promise<void>>;
  unsubscribe: Mock<(channel: string) => Promise<void>>;
  quit: Mock<() => Promise<void>>;
  emit(event: string, ...args: unknown[]): boolean;
}

interface SubscriberState {
  last: SubscriberConnection | null;
  opened: number;
  /** When set, a `SUBSCRIBE` waits for it, as one Redis has not acknowledged yet does. */
  gate: Promise<void> | null;
}

const subscriber = vi.hoisted((): SubscriberState => ({ last: null, opened: 0, gate: null }));

vi.mock('ioredis', async (importOriginal) => ({
  // The adapter opens its subscriber through the default export; the publisher's
  // client is the real class, over no connection.
  ...(await importOriginal<typeof import('ioredis')>()),
  default: class implements SubscriberConnection {
    readonly subscribe = vi.fn((_channel: string) => subscriber.gate ?? Promise.resolve());
    readonly unsubscribe = vi.fn(async (_channel: string) => undefined);
    readonly quit = vi.fn(async () => undefined);
    readonly disconnect = vi.fn();
    private readonly emitter = new EventEmitter();
    constructor() {
      subscriber.last = this;
      subscriber.opened += 1;
    }
    on(event: string, listener: (...args: unknown[]) => void) {
      this.emitter.on(event, listener);
      return this;
    }
    emit(event: string, ...args: unknown[]) {
      return this.emitter.emit(event, ...args);
    }
  },
}));

function setup() {
  const publish = vi.fn(async () => 1);
  const config = new ConfigService({ redis: { host: 'redis', port: 6379 } });
  const pubSub = new RedisPubSubAdapter(redisFake({ publish }), config);
  const connection = (): SubscriberConnection => {
    if (!subscriber.last) throw new Error('The adapter opened no subscriber connection');
    return subscriber.last;
  };
  return { pubSub, publish, connection };
}

describe('RedisPubSubAdapter', () => {
  it('publishes the payload as JSON on the command client, and rejects when Redis refuses', async () => {
    const { pubSub, publish } = setup();
    const before = subscriber.opened;
    await pubSub.publish('bots:stream:b-1', { type: 'text', text: 'hi' });
    expect(publish).toHaveBeenCalledWith('bots:stream:b-1', '{"type":"text","text":"hi"}');
    expect(subscriber.opened).toBe(before);
    publish.mockRejectedValueOnce(new Error('down'));
    await expect(pubSub.publish('c', {})).rejects.toThrow('down');
  });

  it("passes a channel's JSON messages, parsed, to its listeners only", async () => {
    const { pubSub, connection } = setup();
    const mine = vi.fn();
    const theirs = vi.fn();
    await pubSub.subscribe(['a'], mine, vi.fn());
    await pubSub.subscribe(['b'], theirs, vi.fn());

    connection().emit('message', 'a', '{"n":1}');
    connection().emit('message', 'a', '{not json');

    expect(mine).toHaveBeenCalledTimes(1);
    expect(mine).toHaveBeenCalledWith({ n: 1 });
    expect(theirs).not.toHaveBeenCalled();
  });

  /** Two tabs of one chat share a channel; the first to close must not deafen the other. */
  it('subscribes a channel once and unsubscribes it when its last listener leaves', async () => {
    const { pubSub, connection } = setup();
    const offA = await pubSub.subscribe(['a'], vi.fn(), vi.fn());
    const offB = await pubSub.subscribe(['a', 'a'], vi.fn(), vi.fn());
    expect(connection().subscribe).toHaveBeenCalledTimes(1);
    expect(connection().subscribe).toHaveBeenCalledWith('a');

    offA();
    expect(connection().unsubscribe).not.toHaveBeenCalled();
    offB();
    expect(connection().unsubscribe).toHaveBeenCalledWith('a');
  });

  /**
   * The regression: the second of two tabs opening at once saw the channel
   * already listed, skipped the `SUBSCRIBE` and said `ready` before Redis had
   * acknowledged it, so a change in that gap never reached it.
   */
  it('makes a later listener wait for the subscription already in flight', async () => {
    const { pubSub, connection } = setup();
    let acknowledge: () => void = () => {};
    subscriber.gate = new Promise<void>((resolve) => {
      acknowledge = resolve;
    });
    try {
      const first = pubSub.subscribe(['a'], vi.fn(), vi.fn());
      let secondReady = false;
      const second = pubSub.subscribe(['a'], vi.fn(), vi.fn()).then(() => {
        secondReady = true;
      });
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(secondReady).toBe(false);

      acknowledge();
      await Promise.all([first, second]);
      expect(secondReady).toBe(true);
      expect(connection().subscribe).toHaveBeenCalledTimes(1);
    } finally {
      subscriber.gate = null;
    }
  });

  it('leaves no channel behind when the subscription is refused', async () => {
    const { pubSub, connection } = setup();
    await pubSub.subscribe(['warm'], vi.fn(), vi.fn());
    connection().subscribe.mockRejectedValueOnce(new Error('refused'));
    await expect(pubSub.subscribe(['a'], vi.fn(), vi.fn())).rejects.toThrow('refused');
    expect(connection().unsubscribe).toHaveBeenCalledWith('a');
    await pubSub.subscribe(['a'], vi.fn(), vi.fn());
    expect(connection().subscribe).toHaveBeenCalledTimes(3);
  });

  /**
   * Nothing published while the connection was down reached this replica. A
   * stream left open on it would read live and hear nothing.
   */
  it('tells every subscription once when its connection closes, and keeps none of its channels', async () => {
    const { pubSub, connection } = setup();
    const lostA = vi.fn();
    const lostB = vi.fn();
    const heard = vi.fn();
    await pubSub.subscribe(['a', 'b'], heard, lostA);
    await pubSub.subscribe(['a'], vi.fn(), lostB);

    connection().emit('close');
    connection().emit('message', 'a', '{"n":1}');

    expect(lostA).toHaveBeenCalledTimes(1);
    expect(lostB).toHaveBeenCalledTimes(1);
    expect(heard).not.toHaveBeenCalled();
  });

  /** Once ioredis gives up, that connection never comes back; a stream on it would wait forever. */
  it('opens a new connection for the next stream once the old one has ended', async () => {
    const { pubSub, connection } = setup();
    await pubSub.subscribe(['a'], vi.fn(), vi.fn());
    const ended = connection();

    ended.emit('close');
    ended.emit('end');
    await pubSub.subscribe(['a'], vi.fn(), vi.fn());

    expect(connection()).not.toBe(ended);
    expect(connection().subscribe).toHaveBeenCalledWith('a');
  });

  it('closes its connection on shutdown', async () => {
    const { pubSub, connection } = setup();
    await pubSub.subscribe(['a'], vi.fn(), vi.fn());
    await pubSub.onApplicationShutdown();
    expect(connection().quit).toHaveBeenCalledTimes(1);
  });

  /** The streams of other people share this loop: one's fault is not theirs. */
  describe('when a subscriber fails', () => {
    let logged: Mock<(record: unknown, stack?: string) => void>;

    beforeEach(() => {
      logged = vi.fn();
      vi.spyOn(Logger.prototype, 'error').mockImplementation(logged);
    });

    afterEach(() => {
      vi.restoreAllMocks();
    });

    const failing = () => {
      throw new Error('subscriber fault');
    };

    /** The regression: the throw left the loop, and the `message` handler, so nobody after it heard. */
    it('still gives the message to the subscribers after it, in order', async () => {
      const { pubSub, connection } = setup();
      const order: string[] = [];
      await pubSub.subscribe(['a'], failing, vi.fn());
      await pubSub.subscribe(
        ['a'],
        (payload) => order.push(`2:${JSON.stringify(payload)}`),
        vi.fn(),
      );
      await pubSub.subscribe(
        ['a'],
        (payload) => order.push(`3:${JSON.stringify(payload)}`),
        vi.fn(),
      );

      connection().emit('message', 'a', '1');
      connection().emit('message', 'a', '2');

      expect(order).toEqual(['2:1', '3:1', '2:2', '3:2']);
    });

    /** The regression: streams after the throw stayed open and deaf. */
    it('still tells the subscribers after it that the connection was lost, once each', async () => {
      const { pubSub, connection } = setup();
      const order: string[] = [];
      await pubSub.subscribe(['a', 'b'], vi.fn(), () => {
        order.push('1');
        failing();
      });
      await pubSub.subscribe(['b', 'a'], vi.fn(), () => order.push('2'));
      await pubSub.subscribe(['b'], vi.fn(), () => order.push('3'));

      connection().emit('close');
      connection().emit('close');

      expect(order).toEqual(['1', '2', '3']);
      expect(logged).toHaveBeenCalledTimes(1);
      expect(logged).toHaveBeenCalledWith(
        { message: 'Live stream subscriber failed', callback: 'onLost', channels: ['a', 'b'] },
        expect.any(String),
      );
    });

    it('keeps the failed subscriber, and lets it unsubscribe', async () => {
      const { pubSub, connection } = setup();
      const listener = vi.fn().mockImplementationOnce(failing);
      const off = await pubSub.subscribe(['a'], listener, vi.fn());

      connection().emit('message', 'a', '1');
      connection().emit('message', 'a', '2');
      expect(listener).toHaveBeenLastCalledWith(2);

      off();
      expect(connection().unsubscribe).toHaveBeenCalledWith('a');
    });

    /** A turn's text is a message per delta: a listener that always fails would log every one. */
    it('logs a listener that keeps failing once, and each subscriber on its own', async () => {
      const { pubSub, connection } = setup();
      await pubSub.subscribe(['a', 'a', 'b'], failing, failing);
      await pubSub.subscribe(['a'], failing, vi.fn());

      connection().emit('message', 'a', '1');
      connection().emit('message', 'a', '2');
      connection().emit('message', 'b', '3');
      expect(logged.mock.calls.map(([record]) => record)).toEqual([
        { message: 'Live stream subscriber failed', callback: 'listener', channels: ['a', 'b'] },
        { message: 'Live stream subscriber failed', callback: 'listener', channels: ['a'] },
      ]);

      connection().emit('close');
      expect(logged).toHaveBeenCalledTimes(3);
    });

    /** `() => void` takes an async function too, and Node ends the process on a rejection nobody took. */
    it('contains a callback that rejects', async () => {
      const unhandled = vi.fn();
      process.on('unhandledRejection', unhandled);
      try {
        const { pubSub, connection } = setup();
        const heard = vi.fn();
        const lost = vi.fn();
        const rejecting = async () => failing();
        await pubSub.subscribe(['a'], rejecting, rejecting);
        await pubSub.subscribe(['a'], heard, lost);

        connection().emit('message', 'a', '1');
        connection().emit('message', 'a', '2');
        connection().emit('close');
        // Node reports an unhandled rejection once the microtasks have run.
        await new Promise((resolve) => setImmediate(resolve));

        expect(heard).toHaveBeenCalledTimes(2);
        expect(lost).toHaveBeenCalledTimes(1);
        expect(unhandled).not.toHaveBeenCalled();
        expect(logged.mock.calls.map(([record]) => record)).toEqual([
          expect.objectContaining({ callback: 'listener' }),
          expect.objectContaining({ callback: 'onLost' }),
        ]);
      } finally {
        process.off('unhandledRejection', unhandled);
      }
    });

    it.each([
      [
        'an error that quotes it',
        (payload: unknown) => new TypeError(`bad ${JSON.stringify(payload)}`),
      ],
      ['the payload itself', (payload: unknown) => payload],
    ])('never logs what was published: thrown as %s', async (_case, faultOf) => {
      const { pubSub, connection } = setup();
      const listener = (payload: unknown) => {
        throw faultOf(payload);
      };
      await pubSub.subscribe(['a'], listener, vi.fn());

      connection().emit('message', 'a', '"a private\\nmessage"');

      expect(logged).toHaveBeenCalledTimes(1);
      expect(JSON.stringify(logged.mock.calls)).not.toContain('private');
    });

    /** The regression: reading the fault for the log threw in its turn, out of the boundary. */
    describe.each(['stack', 'message', 'name'])(
      'with an error whose %s cannot be read',
      (property) => {
        const unreadable = () =>
          Object.defineProperty(new Error('private'), property, {
            get: () => {
              throw new Error('private getter');
            },
          });

        it.each([
          [
            'thrown',
            () => {
              throw unreadable();
            },
          ],
          ['rejected', () => Promise.reject(unreadable())],
        ])('%s, still reaches the next subscriber and logs a fixed text', async (_how, fail) => {
          const unhandled = vi.fn();
          process.on('unhandledRejection', unhandled);
          try {
            const { pubSub, connection } = setup();
            const heard = vi.fn();
            const lost = vi.fn();
            await pubSub.subscribe(['a'], fail, fail);
            await pubSub.subscribe(['a'], heard, lost);

            connection().emit('message', 'a', '1');
            connection().emit('close');
            await new Promise((resolve) => setImmediate(resolve));

            expect(heard).toHaveBeenCalledTimes(1);
            expect(lost).toHaveBeenCalledTimes(1);
            expect(unhandled).not.toHaveBeenCalled();
            expect(logged.mock.calls).toEqual([
              [expect.objectContaining({ callback: 'listener' }), 'unreadable error'],
              [expect.objectContaining({ callback: 'onLost' }), 'unreadable error'],
            ]);
          } finally {
            process.off('unhandledRejection', unhandled);
          }
        });
      },
    );

    it('says what kind of error it was, and where', async () => {
      const { pubSub, connection } = setup();
      await pubSub.subscribe(
        ['a'],
        function namedListener() {
          throw new TypeError('bad');
        },
        vi.fn(),
      );
      connection().emit('message', 'a', '1');
      expect(logged.mock.calls[0]?.[1]).toMatch(
        /^TypeError: .*\n\s+at .*redis-pub-sub\.adapter\.spec/,
      );
    });
  });

  describe('when the subscriptions change during a delivery', () => {
    it('gives nothing more to a subscriber an earlier one ended', async () => {
      const { pubSub, connection } = setup();
      const third = vi.fn();
      let endSecond = () => {};
      const second = vi.fn();
      await pubSub.subscribe(['a'], () => endSecond(), vi.fn());
      endSecond = await pubSub.subscribe(['a'], second, vi.fn());
      await pubSub.subscribe(['a'], third, vi.fn());

      connection().emit('message', 'a', '1');

      expect(second).not.toHaveBeenCalled();
      expect(third).toHaveBeenCalledTimes(1);
      expect(connection().unsubscribe).not.toHaveBeenCalled();
    });

    /** Told that it is lost, a subscriber hears nothing more, the message being delivered included. */
    it('gives nothing more to a subscriber that was told its connection is gone', async () => {
      const { pubSub, connection } = setup();
      const second: string[] = [];
      await pubSub.subscribe(['a'], () => connection().emit('close'), vi.fn());
      await pubSub.subscribe(
        ['a'],
        () => second.push('heard'),
        () => second.push('lost'),
      );

      connection().emit('message', 'a', '1');

      expect(second).toEqual(['lost']);
    });

    /** Ending the lost subscription afterwards must not take the channel its successor is on. */
    it('keeps a subscription made while the loss is being told', async () => {
      const { pubSub, connection } = setup();
      const again = vi.fn();
      const lostAgain = vi.fn();
      const lostSecond = vi.fn();
      let redialled: Promise<unknown> = Promise.resolve();
      const off = await pubSub.subscribe(['a'], vi.fn(), () => {
        redialled = pubSub.subscribe(['a'], again, lostAgain);
      });
      await pubSub.subscribe(['a'], vi.fn(), lostSecond);

      connection().emit('close');
      await redialled;
      off();
      connection().emit('message', 'a', '1');

      expect(lostSecond).toHaveBeenCalledTimes(1);
      expect(lostAgain).not.toHaveBeenCalled();
      expect(again).toHaveBeenCalledTimes(1);
      expect(connection().subscribe).toHaveBeenCalledTimes(2);
      expect(connection().unsubscribe).not.toHaveBeenCalled();
    });
  });
});
