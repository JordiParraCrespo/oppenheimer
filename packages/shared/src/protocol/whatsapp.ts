import { z } from 'zod';
import {
  WHATSAPP_CHAT_KINDS,
  WHATSAPP_JID_MAX,
  WHATSAPP_JID_MIN,
} from '../schemas/whatsapp.schema.js';
import { Duration } from '../time/index.js';
import { wireInstant } from './formats.js';
import { REASON_MAX_CHARS } from './free-text.js';
import { commandIdSchema, OUTBOX_KEY_MAX_CHARS } from './primitives.js';

/**
 * WhatsApp on the link: the messages behind the `whatsapp` capability. A runner
 * that names it holds one WhatsApp linked device — OpenClaw's route, the
 * WhatsApp Web multi-device protocol, a number the owner has — and its keys
 * never leave the host. The control plane asks it to pair, unpair and send; the
 * runner tells it how the device stands and hands it each message that arrives,
 * which the control plane keeps so the owner's bots can read the chats. Part of
 * `protocolMessageSchema`, which is where every kind is listed.
 */

/** How many messages one `whatsapp.messages` carries at most. */
export const WHATSAPP_BATCH_MAX_MESSAGES = 50;

/**
 * The longest text one message carries on the link, in characters. WhatsApp
 * allows more; a longer one is cut on the host with a note, so one pasted
 * essay cannot fill a frame.
 */
export const WHATSAPP_TEXT_MAX_CHARS = 8_000;

/**
 * How many people one reported message names as mentioned at most; a runner
 * keeps the first ones of a message that names more.
 */
export const WHATSAPP_MENTIONS_MAX = 64;

/** The longest id WhatsApp gives a message. */
export const WHATSAPP_MESSAGE_ID_MAX_CHARS = 128;

/** The longest text a pairing QR code holds. */
export const WHATSAPP_QR_MAX_CHARS = 1024;

/** A WhatsApp JID (`34600111222@s.whatsapp.net`, `1203…@g.us`). A fresh schema per use. */
const jid = () => z.string().min(WHATSAPP_JID_MIN).max(WHATSAPP_JID_MAX);

/** The longest name of a chat or a person that the link carries. */
const WHATSAPP_NAME_MAX_CHARS = 200;

/** A name WhatsApp gives a chat or a person: a push name, a contact, a group subject. */
const displayName = () => z.string().min(1).max(WHATSAPP_NAME_MAX_CHARS);

/** The longest a received voice note may say it runs, in seconds: a day. */
const WHATSAPP_VOICE_NOTE_MAX_SECONDS = Duration.days(1).toSeconds();

/** How the linked device stands, as the runner sees it. */
export const WHATSAPP_DEVICE_STATES = [
  /** No device: never paired, or unpaired from the console. */
  'unlinked',
  /** Waiting for the phone to scan `qr`. */
  'pairing',
  /** Paired, and the socket to WhatsApp is not up yet (or is reconnecting). */
  'connecting',
  /** Paired and online: messages flow both ways. */
  'connected',
  /** The phone removed the device, or WhatsApp logged it out: pair again. */
  'logged_out',
] as const;
export type WhatsappDeviceState = (typeof WHATSAPP_DEVICE_STATES)[number];

/**
 * Pair a new linked device. The runner answers with `whatsapp.state` frames:
 * `pairing` with each QR code WhatsApp issues (one every twenty seconds or
 * so, while the pairing window lasts), then `connected` once the phone has
 * scanned one, or `unlinked` when the window closed unscanned. Refused with
 * `command.failed`: `WA_001` the host already holds a device.
 */
export const whatsappLinkSchema = z.object({
  type: z.literal('whatsapp.link'),
  commandId: commandIdSchema,
});

export type WhatsappLinkMessage = z.infer<typeof whatsappLinkSchema>;

/**
 * Log the device out of WhatsApp and delete its keys from the host. Answered
 * with `whatsapp.state` `unlinked`; a host with no device answers the same.
 */
export const whatsappUnlinkSchema = z.object({
  type: z.literal('whatsapp.unlink'),
  commandId: commandIdSchema,
});

export type WhatsappUnlinkMessage = z.infer<typeof whatsappUnlinkSchema>;

/**
 * How the device stands. Sent after every hello, on every change, and in
 * answer to `whatsapp.link` and `whatsapp.unlink`. The control plane keeps the
 * last one on the host's account; it is a state, not an event, so a lost one
 * is replaced by the next.
 */
export const whatsappStateSchema = z.object({
  type: z.literal('whatsapp.state'),
  state: z.enum(WHATSAPP_DEVICE_STATES),
  /** The QR code's text while `pairing`, which the console draws. */
  qr: z.string().min(1).max(WHATSAPP_QR_MAX_CHARS).optional(),
  /** When `qr` stops being valid. */
  qrExpiresAt: wireInstant().optional(),
  /** The paired number's JID, once paired. */
  phone: jid().optional(),
  /** The paired account's own WhatsApp name, once known. */
  name: displayName().optional(),
  /** Why the device is `logged_out` or `unlinked`, in the runner's words. */
  reason: z.string().max(REASON_MAX_CHARS).optional(),
});

export type WhatsappStateMessage = z.infer<typeof whatsappStateSchema>;

/**
 * What a message carries besides its text. Only the kind is sent: media stays
 * on the phone, except a voice note or an image the control plane asks for
 * (`whatsapp.media.get`).
 */
export const WHATSAPP_MEDIA_KINDS = [
  'image',
  'video',
  'audio',
  'document',
  'sticker',
  'contact',
  'location',
] as const;
export type WhatsappMediaKind = (typeof WHATSAPP_MEDIA_KINDS)[number];

/**
 * One message, as the runner turns WhatsApp's into the shape the control
 * plane keeps. Messages the owner sends from their phone come too
 * (`fromMe`), so a bot reads the conversation as the owner sees it.
 */
export const whatsappInboundSchema = z.object({
  /** The runner's outbox key for it, which `whatsapp.ack` names. */
  key: z.string().min(1).max(OUTBOX_KEY_MAX_CHARS),
  /** WhatsApp's message id, unique within its chat. */
  id: z.string().min(1).max(WHATSAPP_MESSAGE_ID_MAX_CHARS),
  chatId: jid(),
  chatKind: z.enum(WHATSAPP_CHAT_KINDS),
  /** The group's subject, or the other person's name in a direct chat. */
  chatName: displayName().optional(),
  senderId: jid(),
  senderName: displayName().optional(),
  fromMe: z.boolean(),
  /** The text, or a media message's caption; empty for media with none. */
  text: z.string().max(WHATSAPP_TEXT_MAX_CHARS),
  media: z.enum(WHATSAPP_MEDIA_KINDS).optional(),
  /** The message it replies to, when it quotes one. */
  quotedId: z.string().min(1).max(WHATSAPP_MESSAGE_ID_MAX_CHARS).optional(),
  /**
   * Who wrote the message `quotedId` names, by phone number when the runner
   * knows it, as `senderId` is. A reply to the linked number is one of the
   * two things that wake a bot in a group. A runner from before it sends
   * none.
   */
  quotedSenderId: jid().optional(),
  /**
   * Whom the message @-mentions, by phone number when known, as `senderId`
   * is: a mention of the linked number wakes a bot in a group. A runner from
   * before it sends none.
   */
  mentions: z.array(jid()).max(WHATSAPP_MENTIONS_MAX).optional(),
  /**
   * How long a voice note runs, in seconds, as WhatsApp gives it. Only on a
   * voice note a runner can hand over (`whatsapp.voice`); a runner from
   * before it sends none, and its voice notes stay `[audio]`.
   */
  voiceSeconds: z.number().int().min(0).max(WHATSAPP_VOICE_NOTE_MAX_SECONDS).optional(),
  sentAt: wireInstant(),
});

export type WhatsappInbound = z.infer<typeof whatsappInboundSchema>;

/**
 * Messages that arrived, oldest first. The runner keeps each on disk until
 * the control plane acknowledges it, so a link that drops loses none, and it
 * resends what is unacknowledged on the next link. Messages from before the
 * device was paired are never sent: no history sync.
 */
export const whatsappMessagesSchema = z.object({
  type: z.literal('whatsapp.messages'),
  messages: z.array(whatsappInboundSchema).min(1).max(WHATSAPP_BATCH_MAX_MESSAGES),
});

export type WhatsappMessagesMessage = z.infer<typeof whatsappMessagesSchema>;

/** How many chats one `whatsapp.chats` carries at most; a longer list goes in several. */
export const WHATSAPP_CHATS_BATCH_MAX = 500;

/** One chat the number can be reached in, as its device knows it before any message. */
export const whatsappKnownChatSchema = z.object({
  chatId: jid(),
  chatKind: z.enum(WHATSAPP_CHAT_KINDS),
  /** The group's subject, or the contact's name as the phone saved it or WhatsApp shows it. */
  chatName: displayName().optional(),
});

export type WhatsappKnownChat = z.infer<typeof whatsappKnownChatSchema>;

/**
 * The chats the number can be reached in, so Settings lists them before
 * anyone writes: the groups it is in and the people among its contacts. The
 * runner sends the whole list, in frames of `WHATSAPP_CHATS_BATCH_MAX`, when
 * the device connects, and again when it joins a group, a group is renamed
 * or its contacts change, so it is a state the control plane keeps, never a
 * history: no message travels with it. Not acknowledged; a lost frame is
 * replaced by the next list. A runner from before it sends none, and its
 * chats appear only once one writes.
 */
export const whatsappChatsSchema = z.object({
  type: z.literal('whatsapp.chats'),
  chats: z.array(whatsappKnownChatSchema).min(1).max(WHATSAPP_CHATS_BATCH_MAX),
});

export type WhatsappChatsMessage = z.infer<typeof whatsappChatsSchema>;

/** How many numbers' last identity change the runner keeps and sends at most. */
export const WHATSAPP_IDENTITIES_MAX = 200;

/** A number whose WhatsApp moved to another phone, and when WhatsApp said so. */
export const whatsappIdentityChangeSchema = z.object({
  /** The number's JID, by phone number where the runner knows it. */
  phone: jid(),
  at: wireInstant(),
});

export type WhatsappIdentityChange = z.infer<typeof whatsappIdentityChangeSchema>;

/**
 * The numbers whose WhatsApp moved to another phone (a new phone, or the SIM
 * in someone else's: whatsmeow's `IdentityChange`), the last change of each,
 * newest first. The runner keeps them on disk and sends the whole list when
 * the device connects and whenever one comes, so it is a state the control
 * plane keeps, never a history.
 * Not acknowledged; a lost frame is replaced by the next. A linked desktop
 * is not a change. A runner from before it sends none, and nothing is held.
 */
export const whatsappIdentitiesSchema = z.object({
  type: z.literal('whatsapp.identities'),
  changes: z.array(whatsappIdentityChangeSchema).max(WHATSAPP_IDENTITIES_MAX),
});

export type WhatsappIdentitiesMessage = z.infer<typeof whatsappIdentitiesSchema>;

/** The control plane stored these messages; the runner forgets them. */
export const whatsappAckSchema = z.object({
  type: z.literal('whatsapp.ack'),
  keys: z
    .array(z.string().min(1).max(OUTBOX_KEY_MAX_CHARS))
    .min(1)
    .max(WHATSAPP_BATCH_MAX_MESSAGES),
});

export type WhatsappAckMessage = z.infer<typeof whatsappAckSchema>;

/**
 * Send a text message to one chat, as the paired number. Answered by
 * `whatsapp.sent` with the same `commandId`, or `command.failed`:
 * `WA_002` no device is connected, `WA_003` WhatsApp refused it,
 * `WA_004` the host's own send budget is spent.
 */
export const whatsappSendSchema = z.object({
  type: z.literal('whatsapp.send'),
  commandId: commandIdSchema,
  chatId: jid(),
  text: z.string().min(1).max(WHATSAPP_TEXT_MAX_CHARS),
  /**
   * The message this one answers, shown quoted above it: its WhatsApp id
   * and who wrote it. Optional, so a runner from before it sends the text
   * unquoted: the link only grows.
   */
  replyTo: z
    .object({
      id: z.string().min(1).max(WHATSAPP_MESSAGE_ID_MAX_CHARS),
      senderId: jid(),
    })
    .optional(),
});

export type WhatsappSendMessage = z.infer<typeof whatsappSendSchema>;

/**
 * The most UTF-16 code units a WhatsApp reaction holds: one emoji, the
 * longest family or flag sequence with room; empty takes one back.
 */
export const WHATSAPP_REACTION_MAX = 32;

/**
 * React to one message in a chat, as the paired number: the emoji WhatsApp
 * shows under it, replacing the number's own reaction there; an empty
 * `emoji` takes it back. It spends the host's send budget as a text does.
 * Answered by `whatsapp.sent` with the same `commandId` (the reaction's own
 * id), or `command.failed`: `WA_002` no device is connected, `WA_003`
 * WhatsApp refused it, `WA_004` the host's own send budget is spent. Sent
 * only to a runner that names `whatsapp.react`.
 */
export const whatsappReactSchema = z.object({
  type: z.literal('whatsapp.react'),
  commandId: commandIdSchema,
  chatId: jid(),
  /** The message reacted to: its WhatsApp id and who wrote it. */
  messageId: z.string().min(1).max(WHATSAPP_MESSAGE_ID_MAX_CHARS),
  senderId: jid(),
  emoji: z.string().max(WHATSAPP_REACTION_MAX),
});

export type WhatsappReactMessage = z.infer<typeof whatsappReactSchema>;

/** WhatsApp took the message: its id and when it was sent. */
export const whatsappSentSchema = z.object({
  type: z.literal('whatsapp.sent'),
  commandId: commandIdSchema,
  id: z.string().min(1).max(WHATSAPP_MESSAGE_ID_MAX_CHARS),
  sentAt: wireInstant(),
});

export type WhatsappSentMessage = z.infer<typeof whatsappSentSchema>;

/**
 * The largest voice note `whatsapp.media` carries, in bytes before base64:
 * one frame under `LINK_MAX_FRAME_BYTES` with room for its envelope. A
 * WhatsApp voice note is Ogg/Opus at about 16 kbit/s, so this is two minutes
 * and more; a longer one is refused (`WA_006`) rather than split.
 */
export const WHATSAPP_VOICE_NOTE_MAX_BYTES = 352 * 1024;

/** The longest MIME type of a voice note or an image, its codecs included. */
export const WHATSAPP_MIMETYPE_MAX_CHARS = 128;

/** What `whatsapp.media.get` asks for: a voice note to hear, or an image to see. */
export const WHATSAPP_MEDIA_GET_KINDS = ['voice', 'image'] as const;
export type WhatsappMediaGetKind = (typeof WHATSAPP_MEDIA_GET_KINDS)[number];

/**
 * The largest image `whatsapp.media` carries, in bytes before base64: the
 * same one frame a voice note fits in. A larger image WhatsApp holds is
 * scaled down and re-encoded as a JPEG on the host until it fits, so a photo
 * is never refused for its size.
 */
export const WHATSAPP_IMAGE_MAX_BYTES = 352 * 1024;

/**
 * Hand over a voice note (to be transcribed) or an image (to be seen) the
 * number received. The runner keeps what it needs to fetch one (the
 * message's media key and path, never the bytes) for
 * `WHATSAPP_VOICE_NOTE_KEPT_HOURS`, and downloads it from WhatsApp only when
 * asked. Answered by `whatsapp.media` with the same `commandId`, or
 * `command.failed`: `WA_002` no device is connected, `WA_005` no such media
 * the host still knows by that id, `WA_006` it is larger than the host hands
 * over (a voice note past `WHATSAPP_VOICE_NOTE_MAX_BYTES`, an image it could
 * not scale to `WHATSAPP_IMAGE_MAX_BYTES`), `WA_007` WhatsApp would not hand
 * it over. A voice note is asked only of a runner that names `whatsapp.voice`,
 * an image only of one that names `whatsapp.image`.
 */
export const whatsappMediaGetSchema = z.object({
  type: z.literal('whatsapp.media.get'),
  commandId: commandIdSchema,
  chatId: jid(),
  /** WhatsApp's id of the media's message. */
  messageId: z.string().min(1).max(WHATSAPP_MESSAGE_ID_MAX_CHARS),
  /** What is asked for; absent is a voice note, as before images were. */
  kind: z.enum(WHATSAPP_MEDIA_GET_KINDS).optional(),
});

export type WhatsappMediaGetMessage = z.infer<typeof whatsappMediaGetSchema>;

/** How long a runner can still fetch a voice note or an image it received. */
export const WHATSAPP_VOICE_NOTE_KEPT_HOURS = 48;

/**
 * A voice note, as WhatsApp stored it: decrypted, in its own container; or an
 * image, as WhatsApp stored it, or the host's smaller JPEG of it.
 */
export const whatsappMediaSchema = z.object({
  type: z.literal('whatsapp.media'),
  commandId: commandIdSchema,
  /** Its MIME type: `audio/ogg; codecs=opus` for a voice note, `image/jpeg` for most images. */
  mimetype: z.string().min(1).max(WHATSAPP_MIMETYPE_MAX_CHARS),
  /** The bytes, base64. */
  data: z
    .string()
    .min(1)
    .max(Math.ceil(Math.max(WHATSAPP_VOICE_NOTE_MAX_BYTES, WHATSAPP_IMAGE_MAX_BYTES) / 3) * 4),
});

export type WhatsappMediaMessage = z.infer<typeof whatsappMediaSchema>;

/**
 * The longest voice note a bot sends, in seconds. A spoken reply is a few
 * sentences; past this, text reads better than a note anyone has to sit
 * through, and the audio stays well inside `WHATSAPP_VOICE_NOTE_MAX_BYTES`.
 */
export const WHATSAPP_VOICE_SEND_MAX_SECONDS = 120;

/**
 * Send a voice note to one chat, as the paired number: Ogg/Opus audio the
 * control plane made, which the runner uploads to WhatsApp's media servers
 * and sends as a push-to-talk audio message, so the phone draws it as a
 * playable voice note rather than a file. The audio lives in this frame and
 * in memory on the host, never on its disk. Answered by `whatsapp.sent` with
 * the same `commandId`, or `command.failed`: `WA_002` no device is connected,
 * `WA_003` WhatsApp refused it (the upload or the message), `WA_004` the
 * host's own send budget is spent (a voice note spends it as a text does),
 * `WA_006` it is larger than `WHATSAPP_VOICE_NOTE_MAX_BYTES` or not Ogg.
 * Sent only to a runner that names `whatsapp.voice.send`.
 */
export const whatsappSendVoiceSchema = z.object({
  type: z.literal('whatsapp.send.voice'),
  commandId: commandIdSchema,
  chatId: jid(),
  /** The audio's MIME type: `audio/ogg; codecs=opus`, the one WhatsApp plays as a voice note. */
  mimetype: z.string().min(1).max(WHATSAPP_MIMETYPE_MAX_CHARS),
  /** The bytes, base64. */
  data: z
    .string()
    .min(1)
    .max(Math.ceil(WHATSAPP_VOICE_NOTE_MAX_BYTES / 3) * 4),
  /** How long it runs, which the phone shows before it is played. */
  seconds: z.number().int().min(1).max(WHATSAPP_VOICE_SEND_MAX_SECONDS),
});

export type WhatsappSendVoiceMessage = z.infer<typeof whatsappSendVoiceSchema>;
