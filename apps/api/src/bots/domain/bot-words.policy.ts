import type { BotMessageRole } from '@oppenheimer/shared';

/** The roles whose messages are a conversation's words, yours and the bot's: what the sidebar shows and a search reads. */
export const BOT_WORD_ROLES = ['user', 'assistant'] as const satisfies readonly BotMessageRole[];
export type BotWordRole = (typeof BOT_WORD_ROLES)[number];
