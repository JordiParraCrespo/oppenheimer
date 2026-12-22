import { CacheService } from '@oppenheimer/backend-cache';
import { vi } from 'vitest';

/**
 * The cache port in memory, with what a caller of it can rely on: a value is
 * JSON, so what comes back is a copy; `setIfAbsent` and `take` are single-use;
 * a missing key is `undefined`. Nothing expires: the lifetime a caller asked
 * for is read from the spy.
 */
class MemoryCache extends CacheService {
  private readonly entries = new Map<string, string>();

  async get<T>(key: string): Promise<T | undefined> {
    const stored = this.entries.get(key);
    return stored === undefined ? undefined : JSON.parse(stored);
  }

  async mget<T>(keys: string[]): Promise<(T | undefined)[]> {
    return Promise.all(keys.map((key) => this.get<T>(key)));
  }

  async set<T>(key: string, value: T): Promise<void> {
    this.entries.set(key, JSON.stringify(value));
  }

  async del(key: string): Promise<void> {
    this.entries.delete(key);
  }

  async getOrSet<T>(key: string, _ttlSeconds: number, load: () => Promise<T>): Promise<T> {
    const cached = await this.get<T>(key);
    if (cached !== undefined) return cached;
    const loaded = await load();
    await this.set(key, loaded);
    return loaded;
  }

  async setIfAbsent<T>(key: string, value: T): Promise<boolean> {
    if (this.entries.has(key)) return false;
    this.entries.set(key, JSON.stringify(value));
    return true;
  }

  async take<T>(key: string): Promise<T | undefined> {
    const stored = await this.get<T>(key);
    this.entries.delete(key);
    return stored;
  }

  async setMax(key: string, value: number): Promise<number> {
    const kept = Math.max((await this.get<number>(key)) ?? value, value);
    this.entries.set(key, JSON.stringify(kept));
    return kept;
  }

  async incrementBy(key: string, by: number): Promise<number> {
    const sum = ((await this.get<number>(key)) ?? 0) + by;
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
  });
}
