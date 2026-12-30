import { type RefCallback, useCallback, useState } from 'react';

const same = (a: readonly unknown[], b: readonly unknown[]) =>
  a.length === b.length && a.every((value, at) => Object.is(value, b[at]));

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
  // Held in state rather than handed to `useCallback`: the React Compiler
  // takes a dependency list only as a literal.
  const [held, setHeld] = useState({ attach, deps });
  if (!same(held.deps, deps)) setHeld({ attach, deps });
  return useCallback(
    (element: T | null) => (element ? (held.attach(element) ?? (() => {})) : undefined),
    [held],
  );
}
