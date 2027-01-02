import { type BotDocumentName, type BotId, botProviderRunsOnHost } from '@oppenheimer/shared';
import type { BotEntity } from '../bot.entity';

/** Each document Settings edits, as the file it is in a bot's home. */
export const BOT_HOME_FILE_OF = {
  soul: 'SOUL.md',
  instructions: 'INSTRUCTIONS.md',
} as const satisfies Record<BotDocumentName, string>;

/**
 * Whether the bot's documents live in its home on its host, so an edit from
 * Settings is written there: the turns of a bot on `host` with a home host
 * and a provider Claude Code speaks run there.
 */
export function botDocumentsOnHost(bot: BotEntity): boolean {
  return bot.runtime === 'host' && bot.homeHostId !== null && botProviderRunsOnHost(bot.provider);
}

/** The bot's home's folder on its host, as its turns name it. */
export function botHomeName(botId: BotId): string {
  return botId.toLowerCase();
}

/**
 * Whether a home's backup came from a write Settings made, which the
 * write's own handler already saved: mirroring it again would race that save.
 */
export function backupOfSettingsWrite(step: string): boolean {
  return step.startsWith('settings ');
}
