import { BOT_DOCUMENT_NAMES, type BotDocumentName } from '@oppenheimer/shared/schemas/bot';
import { z } from 'zod';

/**
 * A document as the bot's folder names it. The names are files on the host,
 * not words, so they are the same in every language.
 */
export const DOCUMENT_FILE: Record<BotDocumentName, string> = {
  soul: 'SOUL.md',
  instructions: 'INSTRUCTIONS.md',
};

/** What opens beside a bot's chat: its two documents, and the memory, whose lines are facts. */
export const BOT_FILES = [...BOT_DOCUMENT_NAMES, 'memory'] as const;
export type BotFile = (typeof BOT_FILES)[number];

export const BOT_FILE_NAME: Record<BotFile, string> = { ...DOCUMENT_FILE, memory: 'MEMORY.md' };

/**
 * Instructions' search: which file it opens on, so Profile's Soul card lands
 * on `SOUL.md`. Anything else opens `INSTRUCTIONS.md`, the page's default.
 */
export const instructionsSearchSchema = z.object({
  file: z.enum(BOT_DOCUMENT_NAMES).optional().catch(undefined),
});
