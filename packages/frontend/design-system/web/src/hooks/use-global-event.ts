import { useEffect, useLayoutEffect, useRef } from 'react';

type EventMap<T> = T extends 'window' ? WindowEventMap : DocumentEventMap;

/**
 * Listens to the window or the document while `handler` is not `null`: a
 * shortcut, a click outside. The listener stays put while the handler
 * changes, so an event between two renders is not missed and the order of
 * listeners holds. An event on an element is that element's own prop.
 */
export function useGlobalEvent<
  Target extends 'window' | 'document',
  Type extends keyof EventMap<Target> & string,
>(
  target: Target,
  type: Type,
  handler: ((event: EventMap<Target>[Type]) => void) | null,
  { capture = false }: { capture?: boolean } = {},
): void {
  const latest = useRef(handler);
  useLayoutEffect(() => {
    latest.current = handler;
  });
  const on = handler !== null;
  useEffect(() => {
    if (!on) return;
    const source: EventTarget = target === 'window' ? window : document;
    const listen = (event: Event) => latest.current?.(event as EventMap<Target>[Type]);
    source.addEventListener(type, listen, { capture });
    return () => source.removeEventListener(type, listen, { capture });
  }, [target, type, on, capture]);
}
