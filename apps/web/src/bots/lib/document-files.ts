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

/** The files every bot has: its two documents, and the memory, whose lines are facts. */
export const BOT_FILES = [...BOT_DOCUMENT_NAMES, 'memory'] as const;
export type BotFile = (typeof BOT_FILES)[number];

export const BOT_FILE_NAME: Record<BotFile, string> = { ...DOCUMENT_FILE, memory: 'MEMORY.md' };

/** A skill opened as a file, by its id; `NEW_SKILL` is one nobody saved yet. */
export type SkillFile = `skill:${string}`;
export const NEW_SKILL = 'skill:new' satisfies SkillFile;

/** What can stand in the editor beside the chat: one of those, or a skill. */
export type OpenFile = BotFile | SkillFile;

export function skillFile(skillId: string): SkillFile {
  return `skill:${skillId}`;
}

export function isSkillFile(file: OpenFile): file is SkillFile {
  return file.startsWith('skill:');
}

/** The skill the file is; null for one nobody saved yet. */
export function skillIdOf(file: SkillFile): string | null {
  return file === NEW_SKILL ? null : file.slice('skill:'.length);
}

/**
 * Instructions' search: which file it opens on, so Profile's Soul card lands
 * on `SOUL.md`. Anything else opens `INSTRUCTIONS.md`, the page's default.
 */
export const instructionsSearchSchema = z.object({
  file: z.enum(BOT_DOCUMENT_NAMES).optional().catch(undefined),
});
