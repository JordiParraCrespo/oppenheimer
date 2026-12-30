import { storedTexts } from '@oppenheimer/frontend-web';
import type { BotDocumentName } from '@oppenheimer/shared/schemas/bot';

/** What was typed in a file and not saved, and the revision it was typed over. */
export interface FileDraft {
  base: number;
  content: string;
}

/**
 * The unsaved text of a bot's files, kept on this device so closing the
 * editor, or the tab, loses nothing. Two tabs on one file are two editors:
 * neither changes under the person as the other is written, and the API
 * refuses the later save of the two.
 */
export const fileDrafts = storedTexts('oppenheimer.bot-file-draft.', { follow: false });

export function fileDraftId(botId: string, file: BotDocumentName): string {
  return `${botId}.${file}`;
}

/** Kept as the revision on a line of its own, then the text, so an emptied file is a draft too. */
export function keptFileDraft(draft: FileDraft): string {
  return `${draft.base}\n${draft.content}`;
}

export function readFileDraft(kept: string): FileDraft | null {
  const end = kept.indexOf('\n');
  const base = Number(kept.slice(0, end));
  if (end < 1 || !Number.isInteger(base)) return null;
  return { base, content: kept.slice(end + 1) };
}

/** What `kept` holds that the file does not say yet; null when the two read the same. */
export function unsavedDraft(kept: string, saved: string): FileDraft | null {
  const draft = readFileDraft(kept);
  return draft && !sameText(draft.content, saved) ? draft : null;
}

/** Line ends aside, which the editor writes in one kind through the whole file. */
export function sameText(one: string, other: string): boolean {
  return one.replaceAll('\r\n', '\n') === other.replaceAll('\r\n', '\n');
}
