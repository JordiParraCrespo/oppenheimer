import type { BotDocumentEntity } from '@oppenheimer/frontend-consumer';
import { useStoredText } from '@oppenheimer/frontend-web';
import { fileDraftId, fileDrafts, unsavedDraft } from '../../lib/file-drafts';

/** Whether this device keeps changes to the file that nobody saved yet. */
export function useUnsavedFile(botId: string, document: BotDocumentEntity): boolean {
  const kept = useStoredText(fileDrafts, fileDraftId(botId, document.name));
  return unsavedDraft(kept, document.content) !== null;
}
