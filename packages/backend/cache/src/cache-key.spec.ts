import { describe, expect, it } from 'vitest';
import type { CacheService } from './cache.service';
import { cacheKey } from './cache-key';

/**
 * A key is found again by the next release and typed by what it holds: its
 * written form, and that the compiler ties a write to the key's type.
 */
describe('cacheKey', () => {
  it('joins the namespace and its parts with colons, each as it is written', () => {
    expect(cacheKey('github:repository', 45678901, 42)).toBe('github:repository:45678901:42');
    expect(cacheKey('authz:roles:v1', 'u', '-', '-', '0', '0')).toBe('authz:roles:v1:u:-:-:0:0');
    expect(cacheKey('lock')).toBe('lock');
  });

  it('refuses at compile time a value its key does not hold', () => {
    const write = (cache: CacheService) => {
      const name = cacheKey<string>('slack:name', 'U1');
      void cache.set(name, 'Ana', 60);
      // @ts-expect-error a number under a string's key
      void cache.set(name, 1, 60);
      // @ts-expect-error a load of another type
      void cache.getOrSet(name, 60, async () => 1);
    };
    expect(write).toBeTypeOf('function');
  });
});
