import Redis from 'ioredis';
import { useTestRedis } from '../../__tests__/integration-services';

const findUserById = vi.fn();
const findMany = vi.fn();

vi.mock('../infrastructure/better-auth.config', () => ({
  auth: {
    get $context() {
      return Promise.resolve({ internalAdapter: { findUserById }, adapter: { findMany } });
    },
  },
}));

import {
  bindSessionStore,
  sessionStore,
} from '../infrastructure/better-auth-secondary-storage.adapter';
import { BetterAuthSessionCacheAdapter } from '../infrastructure/better-auth-session-cache.adapter';

/**
 * `refreshUser` racing another write of the same session copy, against a real
 * Redis, with the database's answers held until the test lets them go. Which
 * rows a real sign-in, deactivation or revocation writes is
 * `session-cache.integration.spec.ts`'s.
 */
describe('A session copy refreshed while it changes (integration)', () => {
  const HOUR = 60 * 60_000;
  const adapter = new BetterAuthSessionCacheAdapter();
  const session = { id: 's-1', token: 'token-1', expiresAt: new Date(Date.now() + HOUR) };
  const copyOf = (user: object) => JSON.stringify({ session, user });
  const cachedUser = async () => {
    const copy = await sessionStore.get(session.token);
    return copy ? JSON.parse(copy).user : null;
  };
  let redis: Redis;
  let binding: { onModuleDestroy(): void };

  beforeAll(async () => {
    await useTestRedis();
    redis = new Redis({
      host: process.env.REDIS_HOST,
      port: Number(process.env.REDIS_PORT),
      db: Number(process.env.REDIS_DB),
      password: process.env.REDIS_PASSWORD,
    });
    binding = bindSessionStore(redis);
  });

  beforeEach(async () => {
    vi.resetAllMocks();
    await redis.del(await redis.keys('ba:*').then((keys) => ['ba:none', ...keys]));
    findMany.mockResolvedValue([session]);
    await sessionStore.set(session.token, copyOf({ name: 'before' }), 3600);
  });

  afterAll(() => {
    binding.onModuleDestroy();
    redis.disconnect();
  });

  /** Holds the refresh once it has asked the database for the user, before it is answered. */
  function heldAtTheDatabase() {
    let answer!: (user: object) => void;
    const asked = new Promise<void>((resolve) => {
      findUserById.mockImplementationOnce(() => {
        resolve();
        return new Promise((answered) => {
          answer = answered;
        });
      });
    });
    return { asked, answer: (user: object) => answer(user) };
  }

  it('never brings back the copy of a session revoked meanwhile', async () => {
    const database = heldAtTheDatabase();
    const refreshing = adapter.refreshUser('user-1');
    await database.asked;

    await sessionStore.delete(session.token);
    database.answer({ id: 'user-1', name: 'after' });
    await refreshing;

    await expect(sessionStore.get(session.token)).resolves.toBeNull();
  });

  it('never leaves an older read of the user over a newer one', async () => {
    const database = heldAtTheDatabase();
    const older = adapter.refreshUser('user-1');
    await database.asked;

    findUserById.mockResolvedValueOnce({ id: 'user-1', isActive: false });
    await adapter.refreshUser('user-1');
    database.answer({ id: 'user-1', isActive: true });
    await older;

    // Gone or newer, never `isActive: true`: a miss answers from the database.
    expect((await cachedUser())?.isActive).not.toBe(true);
  });

  it('rewrites the copy, with a TTL that ends with the session, when nothing else does', async () => {
    findUserById.mockResolvedValue({ id: 'user-1', name: 'after' });

    await adapter.refreshUser('user-1');

    await expect(cachedUser()).resolves.toMatchObject({ name: 'after' });
    const [key] = await redis.keys('ba:*');
    const ttl = await redis.ttl(key as string);
    expect(ttl).toBeGreaterThan(3500);
    expect(ttl).toBeLessThanOrEqual(3600);
  });
});
