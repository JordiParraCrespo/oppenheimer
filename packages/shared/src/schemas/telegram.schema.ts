import { z } from 'zod';
import { botIdSchema, hostIdSchema } from './ids.js';

/**
 * Telegram: a bot the person made with
 * @BotFather, polled by a runner on one of their hosts, the way OpenClaw does
 * it. Their Oppenheimer bots read its chats and write in them.
 */

/** What a person calls a connected bot: "Shop", "Family". */
export const TELEGRAM_LABEL_MAX = 64;

/** Telegram bots one person connects, one per host. */
export const TELEGRAM_ACCOUNTS_MAX = 3;

/** Messages one Oppenheimer bot sends through one Telegram bot in a day, on top of the host's pacing. */
export const TELEGRAM_SENDS_PER_DAY = 200;

/** How long the messages a Telegram bot receives are kept for the owner's bots to read. */
export const TELEGRAM_RETENTION_DAYS = 90;

/** The most messages kept for one Telegram bot, whatever their age: the oldest go first. */
export const TELEGRAM_MESSAGES_KEPT_MAX = 50_000;

/** How an account stands: the runner's bot state, kept as the host last reported it. */
export const TELEGRAM_ACCOUNT_STATUSES = [
  'connecting',
  'connected',
  'revoked',
  'unlinked',
] as const;
export type TelegramAccountStatus = (typeof TELEGRAM_ACCOUNT_STATUSES)[number];

/** How long a `start` link records the owner, in minutes. */
export const TELEGRAM_OWNER_LINK_TTL_MINUTES = 10;

/** What a chat is: one person, or a group (a supergroup is one too). */
export const TELEGRAM_CHAT_KINDS = ['direct', 'group'] as const;
export type TelegramChatKind = (typeof TELEGRAM_CHAT_KINDS)[number];

/** A BotFather token: the bot's id, a colon, and its secret. */
export const TELEGRAM_TOKEN_PATTERN = /^\d{1,20}:[A-Za-z0-9_-]{20,128}$/;
export const TELEGRAM_TOKEN_MAX_CHARS = 160;

/**
 * `POST /telegram/accounts`: connect a bot on one of the caller's hosts by its
 * token, or hand the bot already there a new one (after a revoke).
 */
export const linkTelegramSchema = z.object({
  hostId: hostIdSchema,
  token: z.string().trim().max(TELEGRAM_TOKEN_MAX_CHARS).regex(TELEGRAM_TOKEN_PATTERN),
  label: z.string().trim().max(TELEGRAM_LABEL_MAX).optional(),
});

export type LinkTelegramDto = z.infer<typeof linkTelegramSchema>;
/** What a form holds before the schema has read it. */
export type LinkTelegramInput = z.input<typeof linkTelegramSchema>;

/**
 * `PATCH /telegram/accounts/:id`: which of the caller's Oppenheimer bots
 * answers them on this Telegram bot; null for none.
 */
export const updateTelegramAccountSchema = z.object({
  answeringBotId: botIdSchema.nullable(),
});

export type UpdateTelegramAccountDto = z.infer<typeof updateTelegramAccountSchema>;
