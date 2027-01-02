import type { BotMemoryFactEntity } from '@oppenheimer/frontend-consumer';
import { useSyncExternalStore } from 'react';
import { isUnsaved, memoryDrafts, readMemoryDraft } from '../../lib/memory-draft';

/**
 * Whether this device keeps changes to the bot's memory that nobody saved yet.
 * The answer is the store's snapshot, so a keystroke in the memory re-renders
 * the cover only when the answer moves, not on each change to the draft's text.
 */
export function useUnsavedMemory(botId: string, facts: readonly BotMemoryFactEntity[]): boolean {
  return useSyncExternalStore(
    (onChange) => memoryDrafts.subscribe((changed) => changed === botId && onChange()),
    () => isUnsaved(readMemoryDraft(memoryDrafts.read(botId)), facts),
  );
}
