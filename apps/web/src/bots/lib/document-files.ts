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

/**
 * Instructions' search: which file it opens on, so Profile's Soul card lands
 * on `SOUL.md`. Anything else opens `INSTRUCTIONS.md`, the page's default.
 */
export const instructionsSearchSchema = z.object({
  file: z.enum(BOT_DOCUMENT_NAMES).optional().catch(undefined),
});
