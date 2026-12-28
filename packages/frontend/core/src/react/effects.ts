'use client';
import { useEffect, useLayoutEffect, useRef } from 'react';

/**
 * The only hooks, with the design system's `useGlobalEvent` and `useElement`,
 * that may call `useEffect`. A component or a hook of its own never does: what
 * it needs is derived in render, done in the event handler, or one of these.
 * `.agents/rules/frontend-architecture.md`, "No effects", says which.
 *
 * None takes a dependency array. Each is keyed by one value, `null` for "not
 * now", and calls the latest function it was given, so there is no list to
 * keep right and no stale closure.
 */
type Key = unknown;

const isOff = (key: Key) => key === null || key === undefined;

/**
 * The latest value, for a callback that outlives the render that made it: a
 * socket's listener, a timer. Read `.current` there, never during render.
 */
export function useLatest<T>(value: T): { readonly current: T } {
  const latest = useRef(value);
  // Before any passive effect of this commit can read it.
  useLayoutEffect(() => {
    latest.current = value;
  });
  return latest;
}

/**
 * Runs once for each new `key` that is on screen: marks what was opened as
 * read, exchanges the code an OAuth provider sent back. Not for something a
 * person did, which belongs in that handler, and not to set state from props
 * or a query, which is derived in render.
 *
 * `null` waits, and forgets: the same key after a `null` runs again. Nothing
 * is cleaned up; what must be is a `useSubscription`.
 */
export function useOncePer(key: Key, run: () => void): void {
  const latest = useLatest(run);
  const done = useRef<Key>(null);
  useEffect(() => {
    if (isOff(key)) {
      done.current = null;
      return;
    }
    if (Object.is(done.current, key)) return;
    done.current = key;
    latest.current();
  }, [key, latest]);
}

/**
 * Holds something open while `key` is on screen: `open` starts it and answers
 * how to stop it. A new key stops the last one and opens the next; `null`
 * holds nothing. For a value to draw, read a store with
 * `useSyncExternalStore` instead.
 *
 * `beforePaint` opens it before the browser draws the commit, for a register
 * whose absence would show for a frame.
 */
export function useSubscription(
  key: Key,
  // biome-ignore lint/suspicious/noConfusingVoidType: a source with nothing to stop answers nothing.
  open: () => (() => void) | undefined | void,
  { beforePaint = false }: { beforePaint?: boolean } = {},
): void {
  const latest = useLatest(open);
  const early = beforePaint ? key : null;
  const late = beforePaint ? null : key;
  useLayoutEffect(() => (isOff(early) ? undefined : latest.current()), [early, latest]);
  useEffect(() => (isOff(late) ? undefined : latest.current()), [late, latest]);
}

/**
 * Runs once `ms` after `key` appears, unless the key changes or the component
 * leaves first; `null` sets no timer. `ms` may be a function, read when the
 * timer is set, for a deadline. For a value that settles use
 * `useDebouncedValue`; for a clock, `useNow`.
 */
export function useTimeout(key: Key, ms: number | (() => number), run: () => void): void {
  const latest = useLatest({ key, ms, run });
  useSubscription(key, () => {
    const { ms: wait } = latest.current;
    const timer = setTimeout(
      () => {
        // A new key has rendered, and this timer is about to be cleared.
        if (Object.is(latest.current.key, key)) latest.current.run();
      },
      typeof wait === 'function' ? wait() : wait,
    );
    return () => clearTimeout(timer);
  });
}

/** Runs when the component leaves: a drag to abort, a timer a handler set. */
export function useOnUnmount(run: () => void): void {
  const latest = useLatest(run);
  useEffect(() => () => latest.current(), [latest]);
}
