import { useCallback, useSyncExternalStore } from 'react';
import { storedLists, withListedFirst } from '../lib/stored-list';

/**
 * Marks `id` in the list `key` keeps on this device, the latest first, or
 * takes its mark off. One already as asked writes nothing and wakes no reader.
 */
export function setStoredMark(key: string, id: string, marked: boolean): void {
  if (storedLists.read(key).includes(id) === marked) return;
  storedLists.write(key, (current) => withListedFirst(current, id, marked));
}

/**
 * Whether every one of `ids` is marked in `key`; none is not all. The snapshot
 * is the answer and not the list, so a mark re-renders only the readers whose
 * answer it changes: one row of a long list, not all of them.
 */
export function useAllStoredMarks(key: string, ids: readonly string[]): boolean {
  return useSyncExternalStore(
    useCallback((onChange: () => void) => storedLists.subscribe(key, onChange), [key]),
    () => ids.length > 0 && ids.every((id) => storedLists.read(key).includes(id)),
  );
}

/** Whether `id` is marked in `key`, whoever marked it. */
export function useStoredMark(key: string, id: string): boolean {
  return useAllStoredMarks(key, [id]);
}
