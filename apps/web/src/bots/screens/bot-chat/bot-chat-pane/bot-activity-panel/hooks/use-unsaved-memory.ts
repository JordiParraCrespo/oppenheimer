import type { BotMemoryFactEntity } from '@oppenheimer/frontend-consumer';
import { useStoredText } from '@oppenheimer/frontend-web';
import { isUnsaved, memoryDrafts, readMemoryDraft } from '../../lib/memory-draft';

/** Whether this device keeps changes to the bot's memory that nobody saved yet. */
export function useUnsavedMemory(botId: string, facts: readonly BotMemoryFactEntity[]): boolean {
  return isUnsaved(readMemoryDraft(useStoredText(memoryDrafts, botId)), facts);
}
