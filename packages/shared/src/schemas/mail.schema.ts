import { z } from 'zod';
import { googleRedirectFields } from './google-redirect.schema.js';
import { SHORT_LIST_CURSOR_MAX } from './pagination.schema.js';
import { absoluteUrlSchema, uuidSchema } from './scalars.js';

/**
 * Mail: a person's own Gmail accounts, worked by their bots. A connection is
 * the person's, like a Google Calendar one, and at most this many per person.
 */
export const GMAIL_ACCOUNTS_MAX = 5;

/** What a person calls one of their Gmail accounts: "Personal", "Work". */
export const GMAIL_LABEL_MAX = 64;

/** The longest line a mail's header may be, by RFC 5322: a longer subject cannot be sent whole. */
export const MAIL_SUBJECT_MAX = 998;

/** Why the minute's poll last failed to read a watched account (`gmail_watch_check`). */
export const GMAIL_WATCH_FAILURES = ['disconnected', 'rate_limited', 'unavailable'] as const;
export type GmailWatchFailure = (typeof GMAIL_WATCH_FAILURES)[number];

/**
 * How a watched account stands for the routines that wait on its mail, apart
 * from what those routines did: `ok` when the last read worked, `unchecked`
 * before any read, `disconnected` when Google dropped the grant, `failing`
 * when the latest read failed, and `history_reset` when Gmail no longer kept
 * the history the poll stood on (recently), so mail in the gap woke nothing.
 */
export const GMAIL_WATCH_STATES = [
  'ok',
  'unchecked',
  'disconnected',
  'failing',
  'history_reset',
] as const;
export type GmailWatchState = (typeof GMAIL_WATCH_STATES)[number];

/**
 * `POST /mail/gmail/connections`: start connecting a Gmail account, or, with a
 * `connectionId`, reconnect that one (Google's account chooser opens on it).
 */
export const startGmailConnectionSchema = z.object({
  connectionId: uuidSchema.optional(),
});

export type StartGmailConnectionDto = z.infer<typeof startGmailConnectionSchema>;

/** `POST /mail/gmail/connection`: what Google put on the redirect. */
export const connectGmailSchema = z.object({
  ...googleRedirectFields,
});

export type ConnectGmailDto = z.infer<typeof connectGmailSchema>;

/** `PATCH /mail/gmail/connections/:id`: the name the person and their bots know it by. */
export const updateGmailConnectionSchema = z.object({
  label: z.string().trim().max(GMAIL_LABEL_MAX),
});

export type UpdateGmailConnectionDto = z.infer<typeof updateGmailConnectionSchema>;

/** The most sends one page of `GET /mail/scheduled` holds. */
export const SCHEDULED_MAIL_PAGE_MAX = 100;
/** How many sends a page holds unless `limit` says otherwise. */
export const SCHEDULED_MAIL_PAGE_DEFAULT = 50;

/**
 * `GET /mail/scheduled?limit=&cursor=`: one page of the caller's scheduled
 * sends still waiting, soonest first. `cursor` is the previous page's
 * `meta.nextCursor`, opaque; the walk goes by `(scheduledFor, id)`, so a send
 * scheduled or cancelled between two pages is neither skipped nor read twice.
 */
export const findScheduledMailSchema = z.object({
  limit: z.coerce
    .number<number>()
    .int()
    .min(1)
    .max(SCHEDULED_MAIL_PAGE_MAX)
    .default(SCHEDULED_MAIL_PAGE_DEFAULT),
  cursor: z.string().min(1).max(SHORT_LIST_CURSOR_MAX).optional(),
});
export type FindScheduledMailDto = z.infer<typeof findScheduledMailSchema>;

/**
 * Sending and drafts. A bot never sends to more than this many people at once,
 * and never more than {@link MAIL_SENDS_PER_DAY} messages a day from one
 * account.
 */
export const MAIL_RECIPIENTS_MAX = 10;
export const MAIL_SENDS_PER_DAY = 50;
/** Gmail's own limit on a message, attachments included. */
export const MAIL_MESSAGE_MAX_BYTES = 25 * 1024 * 1024;
/** How many files one message carries. */
export const MAIL_ATTACHMENTS_MAX = 25;
/** Room for Gmail's own ids, of a message and of a part in it: opaque, and far shorter today. */
export const MAIL_MESSAGE_ID_MAX = 100;
export const MAIL_PART_ID_MAX = 50;

/** What a message is: a new one, an answer in a thread, a forward, or a saved draft sent as it stands. */
export const MAIL_PLAN_KINDS = ['new', 'reply', 'reply_all', 'forward', 'draft'] as const;
export type MailPlanKind = (typeof MAIL_PLAN_KINDS)[number];

const fileFacts = {
  filename: z.string().max(255),
  mimeType: z.string().max(255),
  sizeBytes: z.number().int().min(0),
};

/**
 * A file the message carries, by where its bytes are: an attachment of a
 * message in the account, or an image from the bot's chat.
 */
const sourcedAttachmentSchema = z.discriminatedUnion('source', [
  /** A file of a message in the account, by its message and part. */
  z.object({
    source: z.literal('mail'),
    messageId: z.string().min(1).max(MAIL_MESSAGE_ID_MAX),
    partId: z.string().min(1).max(MAIL_PART_ID_MAX),
    ...fileFacts,
  }),
  /** An image the person sent in the bot's chat, by its attachment id. */
  z.object({ source: z.literal('chat'), attachmentId: uuidSchema, ...fileFacts }),
]);

/**
 * A file as a plan carries it. A plan stored before files had a `source`
 * (before 2026-10-29, `#540`) named only files of a message, so one without
 * it reads as `mail`; the shim can go once no approval card from before then
 * is still waiting.
 */
export const mailPlanAttachmentSchema = z.preprocess(
  (value) =>
    value && typeof value === 'object' && !('source' in value)
      ? { ...value, source: 'mail' }
      : value,
  sourcedAttachmentSchema,
);

export type MailPlanAttachment = z.infer<typeof sourcedAttachmentSchema>;

/** Where a planned file is fetched from, as one key: what the send's local bytes are looked up by. */
export function mailAttachmentKey(file: MailPlanAttachment): string {
  return file.source === 'mail'
    ? `mail:${file.messageId}:${file.partId}`
    : `chat:${file.attachmentId}`;
}

/** The longest subject a message has: the most characters RFC 5322 lets one line of a message hold. */
export const MAIL_SUBJECT_MAX = 998;

/** The longest body a plan holds; a draft's longer body is cut for its card and sent whole. */
export const MAIL_PLAN_BODY_MAX = 100_000;

/**
 * A message as it will go, every default resolved: the alias it goes from,
 * the recipients (with whether they were read out of a message rather than
 * given), the subject, the body as written, the threading, the files. A send
 * card shows exactly this, and a yes sends exactly this.
 */
export const mailPlanSchema = z.object({
  kind: z.enum(MAIL_PLAN_KINDS),
  connectionId: uuidSchema,
  accountEmail: z.string(),
  from: z.object({ email: z.string(), name: z.string().nullable() }),
  to: z.array(z.string()).max(MAIL_RECIPIENTS_MAX),
  cc: z.array(z.string()).max(MAIL_RECIPIENTS_MAX),
  bcc: z.array(z.string()).max(MAIL_RECIPIENTS_MAX),
  /** The recipients came from the message answered, not from the call. */
  recipientsFromMail: z.boolean(),
  subject: z.string().max(MAIL_SUBJECT_MAX),
  /** What the bot wrote, in light markdown; the quoted original and the signature are added when sent. */
  body: z.string().max(MAIL_PLAN_BODY_MAX),
  /** The alias's Gmail signature goes below the body. */
  signature: z.boolean(),
  /** The message answered or forwarded, as the card names it. */
  original: z
    .object({
      messageId: z.string(),
      from: z.string(),
      subject: z.string(),
      date: z.string().nullable(),
    })
    .nullable(),
  threadId: z.string().nullable(),
  attachments: z.array(mailPlanAttachmentSchema).max(MAIL_ATTACHMENTS_MAX),
  /** For a draft sent as it stands: the draft, and the version of it the card showed. */
  draftId: z.string().nullable(),
  draftMessageId: z.string().nullable(),
});

export type MailPlan = z.infer<typeof mailPlanSchema>;

/** How much of a draft's body the chat keeps on its card; Gmail has the whole. */
export const MAIL_DRAFT_CARD_BODY_MAX = 5_000;

/**
 * A draft a bot saved, as the chat draws it under the call: the message as
 * planned, its draft id, and where it opens in Gmail.
 */
export const botMailDraftSchema = z.object({
  saved: z.enum(['created', 'updated']),
  draftId: z.string().min(1),
  link: absoluteUrlSchema,
  mail: mailPlanSchema,
});

export type BotMailDraft = z.infer<typeof botMailDraftSchema>;

/** The most threads or messages one organizing call touches; more is several calls, each on its card. */
export const MAIL_ORGANIZE_MAX = 100;

/** How far ahead a bot may schedule a send. */
export const MAIL_SCHEDULE_MAX_DAYS = 90;
