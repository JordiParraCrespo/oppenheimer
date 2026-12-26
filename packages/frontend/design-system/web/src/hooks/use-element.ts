import { type RefCallback, useCallback } from 'react';

/**
 * A ref for code that works on the element itself: an observer, a canvas, an
 * editor that mounts into it. `attach` runs with the element and answers how
 * to let go of it; it runs again when the element or `deps` change. The
 * element is there by definition, so nothing waits for a ref to fill.
 *
 * `attach` sees the render `deps` last changed in. What it calls later, such
 * as a listener, reads a `useLatest`.
 */
export function useElement<T extends Element>(
  // biome-ignore lint/suspicious/noConfusingVoidType: with nothing to let go of, it answers nothing.
  attach: (element: T) => (() => void) | void,
  deps: readonly unknown[],
): RefCallback<T> {
  return useCallback(
    (element: T | null) => (element ? (attach(element) ?? (() => {})) : undefined),
    // biome-ignore lint/correctness/useExhaustiveDependencies: the caller says what a new attach needs.
    deps,
  );
}
