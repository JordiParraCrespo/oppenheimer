import { useStoredText } from '@oppenheimer/frontend-web';
import { memoryDrafts } from '../../lib/memory-draft';

/** Whether this device keeps changes to the bot's memory that nobody saved yet. */
export function useUnsavedMemory(botId: string): boolean {
  return useStoredText(memoryDrafts, botId) !== '';
}
