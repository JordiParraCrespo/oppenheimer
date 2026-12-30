import { type BoundedEntry, CacheService, cacheKey } from '@oppenheimer/backend-cache';
import { vi } from 'vitest';
import { fakeOf } from './port-fake.spec-support';

/**
 * The cache port in memory, with what a caller of it can rely on: a value is
 * JSON, so what comes back is a copy; `setIfAbsent` and `take` are single-use;
 * a missing key is `undefined`. Nothing expires: the lifetime a caller asked
 * for is read from the spy.
 */
class MemoryCache extends CacheService {
  private readonly entries = new Map<string, string>();

  /**
   * What the methods below read through: one public method calling another
   * would show on the spies as a call the code under test never made.
   */
  private read<T>(key: string): T | undefined {
    const stored = this.entries.get(key);
    return stored === undefined ? undefined : JSON.parse(stored);
  }

  async get<T>(key: string): Promise<T | undefined> {
    return this.read<T>(key);
  }

  async mget<T>(keys: string[]): Promise<(T | undefined)[]> {
    return keys.map((key) => this.read<T>(key));
  }

  async set<T>(key: string, value: T): Promise<void> {
    this.entries.set(key, JSON.stringify(value));
  }

  async del(key: string): Promise<void> {
    this.entries.delete(key);
  }

  async getOrSet<T>(key: string, _ttlSeconds: number, load: () => Promise<T>): Promise<T> {
    const cached = this.read<T>(key);
    if (cached !== undefined) return cached;
    const loaded = await load();
    this.entries.set(key, JSON.stringify(loaded));
    return loaded;
  }

  async setIfAbsent<T>(key: string, value: T): Promise<boolean> {
    if (this.entries.has(key)) return false;
    this.entries.set(key, JSON.stringify(value));
    return true;
  }

  async take<T>(key: string): Promise<T | undefined> {
    const stored = this.read<T>(key);
    this.entries.delete(key);
    return stored;
  }

  async delIfEqual<T>(key: string, value: T): Promise<boolean> {
    if (this.entries.get(key) !== JSON.stringify(value)) return false;
    return this.entries.delete(key);
  }

  /** One step here; that Redis makes it one is `cache-consistency.integration.spec.ts`'s to prove. */
  async setWithinLimit({ index, namespace, id, limit }: BoundedEntry, value: unknown) {
    const held = (this.read<string[]>(index) ?? []).filter(
      (other) => other !== id && this.entries.has(cacheKey(namespace, other)),
    );
    if (held.length >= limit) return false;
    this.entries.set(cacheKey(namespace, id), JSON.stringify(value));
    this.entries.set(index, JSON.stringify([...held, id]));
    return true;
  }

  async setMax(key: string, value: number): Promise<number> {
    const kept = Math.max(this.read<number>(key) ?? value, value);
    this.entries.set(key, JSON.stringify(kept));
    return kept;
  }

  async incrementBy(key: string, by: number): Promise<number> {
    const sum = (this.read<number>(key) ?? 0) + by;
    this.entries.set(key, JSON.stringify(sum));
    return sum;
  }
}

/**
 * A fresh, empty cache whose every method is spied on, so a spec reads its
 * calls (`expect(cache.set).toHaveBeenCalledWith(…)`) or steers one answer
 * (`cache.get.mockRejectedValueOnce(…)`).
 */
export function memoryCacheFake() {
  const cache = new MemoryCache();
  return Object.assign(cache, {
    get: vi.spyOn(cache, 'get'),
    mget: vi.spyOn(cache, 'mget'),
    set: vi.spyOn(cache, 'set'),
    del: vi.spyOn(cache, 'del'),
    getOrSet: vi.spyOn(cache, 'getOrSet'),
    setIfAbsent: vi.spyOn(cache, 'setIfAbsent'),
    take: vi.spyOn(cache, 'take'),
    setMax: vi.spyOn(cache, 'setMax'),
    incrementBy: vi.spyOn(cache, 'incrementBy'),
    delIfEqual: vi.spyOn(cache, 'delIfEqual'),
    setWithinLimit: vi.spyOn(cache, 'setWithinLimit'),
  });
}

/**
 * The cache port for code that must not touch it: a method given no answer
 * throws, where `memoryCacheFake` would quietly serve the call. The reads are
 * not spies: their type parameter is one a `Mock` cannot carry.
 */
export function cacheServiceFake(answers: Partial<CacheService> = {}): CacheService {
  const fake = fakeOf<CacheService>('CacheService');
  return fake.track({
    get: answers.get ?? fake.unexpected('get'),
    mget: answers.mget ?? fake.unexpected('mget'),
    set: vi.fn(answers.set ?? fake.unexpected('set')),
    del: vi.fn(answers.del ?? fake.unexpected('del')),
    getOrSet: answers.getOrSet ?? fake.unexpected('getOrSet'),
    setIfAbsent: vi.fn(answers.setIfAbsent ?? fake.unexpected('setIfAbsent')),
    take: answers.take ?? fake.unexpected('take'),
    setMax: vi.fn(answers.setMax ?? fake.unexpected('setMax')),
    incrementBy: vi.fn(answers.incrementBy ?? fake.unexpected('incrementBy')),
    delIfEqual: vi.fn(answers.delIfEqual ?? fake.unexpected('delIfEqual')),
    setWithinLimit: vi.fn(answers.setWithinLimit ?? fake.unexpected('setWithinLimit')),
  });
}
