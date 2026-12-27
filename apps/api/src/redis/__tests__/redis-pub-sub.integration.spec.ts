import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import Redis from 'ioredis';
import { useTestRedis } from '../../__tests__/integration-services';
import { redisConfigFromEnv, redisConnectionOptions } from '../../config/redis.config';
import { RedisPubSubAdapter } from '../infrastructure/redis-pub-sub.adapter';

/**
 * The live streams' subscriber connection against a real Redis that cuts it:
 * one subscriber's fault, in a message or on the loss, leaves the others
 * hearing both, and a stream that subscribes again hears again. The order,
 * the log and what changes mid-delivery are `redis-pub-sub.adapter.spec.ts`.
 */
describe('Redis pub/sub (integration)', () => {
  let redis: Redis;
  let pubSub: RedisPubSubAdapter;

  beforeAll(async () => {
    await useTestRedis();
    const config = redisConfigFromEnv();
    redis = new Redis(redisConnectionOptions(config));
    pubSub = new RedisPubSubAdapter(redis, new ConfigService({ redis: config }));
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  afterAll(async () => {
    await pubSub?.onApplicationShutdown();
    await redis?.quit();
  });

  /** Cuts this file's subscriber only: it is the one on this file's own logical database. */
  async function cutSubscriber(): Promise<void> {
    const clients = String(await redis.call('CLIENT', 'LIST', 'TYPE', 'pubsub')).split('\n');
    const mine = clients.filter((line) => line.includes(` db=${redis.options.db} `));
    expect(mine).toHaveLength(1);
    const id = /^id=(\d+)/.exec(mine[0] ?? '')?.[1];
    expect(await redis.call('CLIENT', 'KILL', 'ID', String(id))).toBe(1);
  }

  it('keeps a failing subscriber from the others, through a cut connection and after it', async () => {
    const error = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    const channel = `redis-pub-sub:${redis.options.db}`;
    const heard: unknown[] = [];
    let lost = 0;
    const fail = () => {
      throw new Error('subscriber fault');
    };
    await pubSub.subscribe([channel], fail, fail);
    await pubSub.subscribe(
      [channel],
      (payload) => heard.push(payload),
      () => {
        lost += 1;
      },
    );

    await pubSub.publish(channel, { n: 1 });
    await expect.poll(() => heard).toEqual([{ n: 1 }]);

    await cutSubscriber();
    await expect.poll(() => lost).toBe(1);

    const off = await pubSub.subscribe([channel], (payload) => heard.push(payload), vi.fn());
    await pubSub.publish(channel, { n: 2 });
    await expect.poll(() => heard).toEqual([{ n: 1 }, { n: 2 }]);
    off();
    await expect.poll(async () => (await redis.pubsub('NUMSUB', channel))[1]).toBe(0);

    expect(lost).toBe(1);
    expect(error).toHaveBeenCalledTimes(2);
  });
});
