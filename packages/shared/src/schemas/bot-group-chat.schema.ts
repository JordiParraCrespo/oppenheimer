import { z } from 'zod';

/**
 * A group chat: the owner and several of their bots in one room. Each bot
 * reads what was said since it last spoke and answers, or keeps out of it; a
 * bot named in a line (`@` in the console, `@Name` in a bot's words) always
 * answers. The bots answer one at a time, so each sees what the ones before
 * it said.
 */
export const BOT_GROUP_CHAT_NAME_MAX = 60;
/** The fewest bots a group chat holds: with one, it is that bot's own chat. */
export const BOT_GROUP_CHAT_MEMBERS_MIN = 2;
/** The most: every member may answer each line, one after another. */
export const BOT_GROUP_CHAT_MEMBERS_MAX = 8;
/** The longest line, in characters: a message of yours, or a bot's answer as posted. */
export const BOT_GROUP_CHAT_LINE_MAX = 20_000;
/** How many lines one read of a room answers, newest first. */
export const BOT_GROUP_CHAT_PAGE_MAX = 100;

/** Who wrote a line: the owner, or one of the bots. */
export const BOT_GROUP_CHAT_AUTHORS = ['owner', 'bot'] as const;
export type BotGroupChatAuthor = (typeof BOT_GROUP_CHAT_AUTHORS)[number];

/** What a line is: words, or a bot's turn that failed to answer (`content` says why). */
export const BOT_GROUP_CHAT_LINE_KINDS = ['message', 'failure'] as const;
export type BotGroupChatLineKind = (typeof BOT_GROUP_CHAT_LINE_KINDS)[number];

const groupChatNameSchema = z.string().trim().min(1).max(BOT_GROUP_CHAT_NAME_MAX);

/** The members, by id: each once, between the fewest and the most. */
const groupChatMembersSchema = z
  .array(z.string().uuid())
  .min(BOT_GROUP_CHAT_MEMBERS_MIN)
  .max(BOT_GROUP_CHAT_MEMBERS_MAX)
  .refine((ids) => new Set(ids).size === ids.length);

/** `POST /bot-group-chats`. The members answer in the order given. */
export const createBotGroupChatSchema = z.object({
  name: groupChatNameSchema,
  botIds: groupChatMembersSchema,
});
export type CreateBotGroupChatDto = z.infer<typeof createBotGroupChatSchema>;

/** `PATCH /bot-group-chats/:id`. `botIds` replaces the members, in their new order. */
export const updateBotGroupChatSchema = z
  .object({
    name: groupChatNameSchema.optional(),
    botIds: groupChatMembersSchema.optional(),
  })
  .refine((body) => body.name !== undefined || body.botIds !== undefined);
export type UpdateBotGroupChatDto = z.infer<typeof updateBotGroupChatSchema>;

/**
 * `POST /bot-group-chats/:id/lines`. `mentions` names, by id, the members who
 * must answer: they answer first, in the room's order, and the rest decide
 * for themselves whether the line is theirs.
 */
export const postBotGroupChatLineSchema = z.object({
  content: z.string().trim().min(1).max(BOT_GROUP_CHAT_LINE_MAX),
  mentions: z
    .array(z.string().uuid())
    .max(BOT_GROUP_CHAT_MEMBERS_MAX)
    .refine((ids) => new Set(ids).size === ids.length)
    .default([]),
});
export type PostBotGroupChatLineDto = z.infer<typeof postBotGroupChatLineSchema>;

/** `GET /bot-group-chats/:id/lines`: older lines before a line's id. */
export const findBotGroupChatLinesSchema = z.object({
  before: z.string().uuid().optional(),
  limit: z.coerce.number().int().min(1).max(BOT_GROUP_CHAT_PAGE_MAX).default(50),
});
export type FindBotGroupChatLinesDto = z.infer<typeof findBotGroupChatLinesSchema>;
