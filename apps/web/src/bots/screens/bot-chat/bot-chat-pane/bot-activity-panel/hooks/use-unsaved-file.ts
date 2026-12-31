import { useStoredText } from '@oppenheimer/frontend-web';
import type { OpenFile } from '../../../../../lib/document-files';
import { fileDraftId, fileDrafts, unsavedDraft } from '../../lib/file-drafts';

/** Whether this device keeps changes to the file that nobody saved yet. */
export function useUnsavedFile(
  botId: string,
  file: OpenFile,
  saved: string,
  same?: (one: string, other: string) => boolean,
): boolean {
  const kept = useStoredText(fileDrafts, fileDraftId(botId, file));
  return unsavedDraft(kept, saved, same) !== null;
}
