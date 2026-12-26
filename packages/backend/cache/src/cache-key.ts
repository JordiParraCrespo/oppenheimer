declare const VALUE: unique symbol;

/**
 * The key of a cached `T`: a plain string at run time, which carries what is
 * stored under it, so the write, the read and the invalidation of one entry
 * agree on its type or fail to compile. Made by {@link cacheKey}, in one
 * function or constant of the module that owns the entry.
 */
export type CacheKey<T> = string & { readonly [VALUE]?: T };

/**
 * `<namespace>:<part>:<part>…`. The namespace is a literal, its first segment
 * the owner's (`github:repositories`): it is what `cache_reads_total` labels a
 * read with, and no two owners share one. A key outlives a deploy, so
 * changing its shape orphans what the last release wrote. Never a secret: a
 * credential goes in as its digest.
 */
export function cacheKey<T>(
  namespace: string,
  ...parts: readonly (string | number)[]
): CacheKey<T> {
  return [namespace, ...parts].join(':');
}
