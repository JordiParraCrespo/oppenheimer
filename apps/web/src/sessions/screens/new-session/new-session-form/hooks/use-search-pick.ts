import { useOncePer } from '@oppenheimer/frontend-core/react';
import { useRef } from 'react';

/**
 * Apply an id named in the address once the list can answer it: the sidebar's
 * `/sessions/new?project=`, a link's `?host=`, or the id the project dialog
 * just made. The chip needs the entity, not the id, and a project also needs
 * the host list, or a default host not yet listed is skipped as gone. The pick
 * runs once per address: a later change by hand stays, and an id the list
 * does not hold is ignored rather than written.
 */
export function useSearchPick<T extends { id: string }>(
  id: string | undefined,
  items: readonly T[] | undefined,
  /** Whether everything the pick reads has settled; the pick waits for it. */
  ready: boolean,
  pick: (item: T) => void,
) {
  const item = id && ready ? items?.find((candidate) => candidate.id === id) : undefined;
  // `useOncePer` forgets while the list does not hold the id; the pick must not
  // run again over a change by hand when the id is back.
  const applied = useRef<string | null>(null);
  useOncePer(item?.id, () => {
    if (!item || applied.current === item.id) return;
    applied.current = item.id;
    pick(item);
  });
}
