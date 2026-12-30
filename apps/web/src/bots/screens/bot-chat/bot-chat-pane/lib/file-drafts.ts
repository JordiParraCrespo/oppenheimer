import { storedTexts } from '@oppenheimer/frontend-web';
import type { BotDocumentName } from '@oppenheimer/shared/schemas/bot';

/** What was typed in a file and not saved, and the revision it was typed over. */
export interface FileDraft {
  base: number;
  content: string;
}

/**
 * The unsaved text of a bot's files, kept on this device so closing the
 * editor, or the tab, loses nothing. Every tab open on the file shows it, and
 * hears when it is saved.
 */
export const fileDrafts = storedTexts('oppenheimer.bot-file-draft.');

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
