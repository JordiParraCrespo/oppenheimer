import * as React from 'react';

/**
 * Whether the window matches a media query, followed as it changes. `fallback`
 * is the answer where nothing can be asked: a server, an old browser, jsdom.
 */
export function useMediaQuery(query: string, fallback: boolean): boolean {
  const subscribe = React.useCallback(
    (onChange: () => void) => {
      const list = globalThis.matchMedia?.(query);
      list?.addEventListener('change', onChange);
      return () => list?.removeEventListener('change', onChange);
    },
    [query],
  );
  return React.useSyncExternalStore(
    subscribe,
    () => globalThis.matchMedia?.(query).matches ?? fallback,
    () => fallback,
  );
}
