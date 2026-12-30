const ids = new WeakMap<object, number>();
let last = 0;

function idOf(value: object): number {
  const known = ids.get(value);
  if (known !== undefined) return known;
  last += 1;
  ids.set(value, last);
  return last;
}

/**
 * One key for several parts, for `useSubscription`: equal while every part is
 * the same one. An object or a function counts by identity, never by what it
 * holds; `undefined` and `null` count as the same part.
 */
export function identityKey(
  ...parts: readonly (object | string | number | boolean | null | undefined)[]
): string {
  return JSON.stringify(
    parts.map((part) =>
      (typeof part === 'object' && part !== null) || typeof part === 'function'
        ? { id: idOf(part) }
        : part,
    ),
  );
}
