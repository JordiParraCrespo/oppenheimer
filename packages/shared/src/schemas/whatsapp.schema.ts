import { z } from 'zod';
import { paginationSchema } from './pagination.schema.js';

/**
 * WhatsApp: a number the person owns, joined as a linked device by a runner on
 * one of their hosts, the way OpenClaw does it. Their bots read its chats and
 * write in them.
 */

/** What a person calls a linked number: "Spare", "Shop". */
export const WHATSAPP_LABEL_MAX = 64;

/** Numbers one person links, one per host. */
export const WHATSAPP_ACCOUNTS_MAX = 3;

/** Messages one bot sends from one number in a day, on top of the host's own budget. */
export const WHATSAPP_SENDS_PER_DAY = 100;

/** How long the messages a number receives are kept for its bots to read. */
export const WHATSAPP_RETENTION_DAYS = 90;

/**
 * The most messages kept for one number, whatever their age: the oldest go
 * first. A busy personal number sees a few hundred a day; this bounds what a
 * runner can make the control plane store for one account.
 */
export const WHATSAPP_MESSAGES_KEPT_MAX = 50_000;

/** How an account stands: the runner's device state, kept as the host last reported it. */
export const WHATSAPP_ACCOUNT_STATUSES = [
  'pairing',
  'connecting',
  'connected',
  'logged_out',
  'unlinked',
] as const;
export type WhatsappAccountStatus = (typeof WHATSAPP_ACCOUNT_STATUSES)[number];

/**
 * `POST /whatsapp/accounts`: link a number on one of the caller's hosts, or
 * pair the one already there again (after a logout, or a QR left unscanned).
 */
export const linkWhatsappSchema = z.object({
  hostId: z.string().uuid(),
  label: z.string().trim().max(WHATSAPP_LABEL_MAX).optional(),
});

export type LinkWhatsappDto = z.infer<typeof linkWhatsappSchema>;

/** One of the caller's linked numbers, as Settings lists it. */
export const whatsappAccountSchema = z.object({
  id: z.string().uuid(),
  hostId: z.string().uuid(),
  label: z.string(),
  status: z.enum(WHATSAPP_ACCOUNT_STATUSES),
  hostOnline: z.boolean(),
  phone: z.string().nullable(),
  displayName: z.string().nullable(),
  qr: z.string().nullable(),
  qrExpiresAt: z.string().nullable(),
  statusReason: z.string().nullable(),
  /** The Oppenheimer bot that answers the owner on this number; null while none does. */
  answeringBotId: z.string().uuid().nullable(),
  /** The owner's own number, confirmed by the code it received, as `+digits`; null before. */
  ownerNumber: z.string().nullable(),
  /** The number a code was sent to and is waiting to be entered, as `+digits`. */
  ownerPendingNumber: z.string().nullable(),
  /** When the code waiting to be entered stops working. */
  ownerCodeExpiresAt: z.string().nullable(),
  linkedAt: z.string(),
});

export type WhatsappAccount = z.infer<typeof whatsappAccountSchema>;

/**
 * `PATCH /whatsapp/accounts/:id`: which of the caller's Oppenheimer bots
 * answers them on this number by default; null for none.
 */
export const updateWhatsappAccountSchema = z.object({
  answeringBotId: z.string().uuid().nullable(),
});

export type UpdateWhatsappAccountDto = z.infer<typeof updateWhatsappAccountSchema>;

/** How long the code sent to the owner's number can be entered. */
export const WHATSAPP_OWNER_CODE_TTL_MINUTES = 10;

/** Wrong codes allowed before a new one has to be asked for. */
export const WHATSAPP_OWNER_CODE_ATTEMPTS_MAX = 5;

/**
 * A phone number in international form, as a person types it: an optional
 * `+`, the country code and the number, 7 to 15 digits in all (E.164), with
 * spaces or dashes between them allowed.
 */
export const WHATSAPP_PHONE_PATTERN = /^\+?[1-9](?:[\s-]?\d){6,14}$/;

/** The digits of a number that matches `WHATSAPP_PHONE_PATTERN`: what its JID is made of. */
export function whatsappPhoneDigits(phone: string): string {
  return phone.replace(/\D/g, '');
}

/**
 * `POST /whatsapp/accounts/:id/owner`: the owner's own number, which the
 * spare number sends a six-digit code to, to be entered in Settings.
 */
export const requestWhatsappOwnerSchema = z.object({
  phone: z.string().trim().regex(WHATSAPP_PHONE_PATTERN),
});

export type RequestWhatsappOwnerDto = z.infer<typeof requestWhatsappOwnerSchema>;

/** `POST /whatsapp/accounts/:id/owner/confirm`: the code the owner's number received. */
export const confirmWhatsappOwnerSchema = z.object({
  code: z
    .string()
    .trim()
    .regex(/^\d{6}$/),
});

export type ConfirmWhatsappOwnerDto = z.infer<typeof confirmWhatsappOwnerSchema>;

/**
 * Chats one number allows besides its owner's: groups and other people. Sized
 * for an owner with a few dozen groups and a few hundred contacts.
 */
export const WHATSAPP_CHAT_GRANTS_MAX = 1_000;

/**
 * The most chats a number's device may report it can be reached in
 * (`whatsapp.chats`): its groups and its saved contacts. Past it, a chat
 * already known is still renamed, and a new one waits for its first message.
 */
export const WHATSAPP_KNOWN_CHATS_MAX = 5_000;

/**
 * How long a reported chat the device stops reporting is kept: a device
 * reports its whole list on every connect and change, so one missing that
 * long has left the number (a group left, a contact deleted).
 */
export const WHATSAPP_KNOWN_CHAT_STALE_DAYS = 7;

/** The most chats one change of who answers names. */
export const WHATSAPP_ROUTE_CHATS_MAX = 200;

/**
 * Who answers a chat a number has seen: no one (`none`: the chat is not
 * allowed, its messages are only kept), the number's default bot
 * (`default`), or one bot of the owner's (`bot`).
 */
export const WHATSAPP_CHAT_ROUTES = ['none', 'default', 'bot'] as const;
export type WhatsappChatRoute = (typeof WHATSAPP_CHAT_ROUTES)[number];

/**
 * `POST /whatsapp/accounts/:id/routes`: who answers a set of the number's
 * chats, at once. `botId` goes with `bot` and only with it.
 */
export const routeWhatsappChatsSchema = z
  .object({
    chatIds: z.array(z.string().min(3).max(128)).min(1).max(WHATSAPP_ROUTE_CHATS_MAX),
    route: z.enum(WHATSAPP_CHAT_ROUTES),
    botId: z.string().uuid().optional(),
  })
  .refine((body) => (body.route === 'bot') === (body.botId !== undefined), {
    message: 'A bot is named with the bot route, and only with it',
    path: ['botId'],
  });

export type RouteWhatsappChatsDto = z.infer<typeof routeWhatsappChatsSchema>;

/** A number's chats are listed as groups or as people, one at a time. */
export const WHATSAPP_CHAT_TABS = ['group', 'person'] as const;
export type WhatsappChatTab = (typeof WHATSAPP_CHAT_TABS)[number];

/**
 * Who answers, as a number's chats are filtered by it: anyone or no one
 * (`all`), those answered at all (`answered`: by a bot of their own, or by the
 * default while the number has one), no one (`none`), the number's default
 * (`default`), or one bot, by its id.
 */
export const WHATSAPP_CHATS_BY = ['all', 'answered', 'none', 'default'] as const;
export const whatsappChatsBySchema = z.union([z.enum(WHATSAPP_CHATS_BY), z.string().uuid()]);
export type WhatsappChatsBy = z.infer<typeof whatsappChatsBySchema>;

/** A page of a number's chats, as Settings shows it. */
export const WHATSAPP_CHATS_PAGE_SIZE = 25;
/** The most chats one page answers. */
export const WHATSAPP_CHATS_MAX_LIMIT = 100;
/** The longest search a number's chats take. */
export const WHATSAPP_CHATS_QUERY_MAX = 200;

/**
 * `GET /whatsapp/accounts/:id/chats`: one page of a number's chats, of one
 * kind (`tab`; both when absent), answered by `by`, holding every word of
 * `q` (case-insensitive), with the counts each narrowing would leave.
 */
export const findWhatsappChatRoutesSchema = paginationSchema.extend({
  tab: z.enum(WHATSAPP_CHAT_TABS).optional(),
  by: whatsappChatsBySchema.default('all'),
  /**
   * A bot a chat is being added to: the chats it already answers and the
   * owner's own (which only the default answers) are left out, counts and
   * all, so the page is the chats it can take.
   */
  except: z.string().uuid().optional(),
  // A NUL can come in a query string and Postgres refuses it in a text parameter.
  q: z
    .string()
    .transform((value) => value.replaceAll('\u0000', ''))
    .pipe(z.string().trim().max(WHATSAPP_CHATS_QUERY_MAX))
    .optional(),
  limit: z.coerce
    .number()
    .int()
    .min(1)
    .max(WHATSAPP_CHATS_MAX_LIMIT)
    .default(WHATSAPP_CHATS_PAGE_SIZE),
});

export type FindWhatsappChatRoutesDto = z.infer<typeof findWhatsappChatRoutesSchema>;
export type FindWhatsappChatRoutesInput = z.input<typeof findWhatsappChatRoutesSchema>;

/** What a chat is on WhatsApp: a person's direct chat, or a group. */
export const WHATSAPP_CHAT_KINDS = ['direct', 'group'] as const;

/**
 * How a chat a number allows stands: `ok`, `unanswered` when the number's last
 * `CHANNEL_UNANSWERED_AFTER` messages there went unanswered, `stopped` when
 * the person asked it to stop writing. A chat it does not allow is `ok`.
 */
export const WHATSAPP_CHAT_HEALTHS = ['ok', 'unanswered', 'stopped'] as const;
export type WhatsappChatHealth = (typeof WHATSAPP_CHAT_HEALTHS)[number];
export type WhatsappChatKind = (typeof WHATSAPP_CHAT_KINDS)[number];

/**
 * A chat the owner allowed on one of their numbers (Settings → WhatsApp,
 * "Allowed chats"): a group or a person besides the owner, and the bot that
 * answers there, or the number's default bot when `botId` is null.
 */
export const whatsappChatGrantSchema = z.object({
  id: z.string().uuid(),
  accountId: z.string().uuid(),
  chatId: z.string(),
  chatKind: z.enum(WHATSAPP_CHAT_KINDS),
  /** The group's or person's name as the number last saw it; null when it has none yet. */
  chatName: z.string().nullable(),
  /** The bot that answers in this chat; null for the number's default bot. */
  botId: z.string().uuid().nullable(),
  /** The bot whose tool allowed it, in the owner's own chat with it; null when allowed in Settings. */
  grantedByBotId: z.string().uuid().nullable(),
  grantedAt: z.string(),
});

export type WhatsappChatGrant = z.infer<typeof whatsappChatGrantSchema>;

/**
 * `POST /whatsapp/accounts/:id/grants`: allow a chat on the number, by its
 * chat id, its name, or (for a person who has not written yet) their phone
 * number; allowing one already allowed changes its bot.
 */
export const allowWhatsappChatSchema = z.object({
  chat: z.string().trim().min(1).max(200),
  botId: z.string().uuid().nullable().optional(),
});

export type AllowWhatsappChatDto = z.infer<typeof allowWhatsappChatSchema>;

/** `PATCH /whatsapp/accounts/:id/grants/:grantId`: which bot answers in the chat; null for the default. */
export const updateWhatsappChatGrantSchema = z.object({
  botId: z.string().uuid().nullable(),
});

export type UpdateWhatsappChatGrantDto = z.infer<typeof updateWhatsappChatGrantSchema>;
