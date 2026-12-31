import type { BotId, OrganizationId, WhatsappChatKind } from '@oppenheimer/shared';
import type { WhatsappMediaKind } from '@oppenheimer/shared/protocol';

/**
 * One message a linked number saw (`whatsapp.messages`), or one its owner's
 * bot sent through it, as the control plane keeps it for the bots to read.
 * Kept for `WHATSAPP_RETENTION_DAYS`; nothing else of a chat is stored.
 */
export interface WhatsappMessage {
  id: string;
  accountId: string;
  organizationId: OrganizationId;
  /** WhatsApp's id, unique within its chat. */
  externalId: string;
  chatId: string;
  chatKind: WhatsappChatKind;
  chatName: string | null;
  senderId: string;
  senderName: string | null;
  fromMe: boolean;
  text: string;
  media: WhatsappMediaKind | null;
  quotedId: string | null;
  sentAt: Date;
  /** The bot that sent it through `send_whatsapp_message`; null for everything else. */
  sentByBotId: BotId | null;
  /**
   * How long a voice note runs, in seconds; null on anything else, and on a
   * voice note from a runner that cannot hand one over.
   */
  voiceSeconds: number | null;
  /** What a voice note says, once a bot needed it heard; null until then. */
  transcript: string | null;
}

/**
 * A message as intake writes it: everything but the row's own id and
 * order, and what only the answering path sets on it.
 */
export type WhatsappMessageDraft = Omit<WhatsappMessage, 'id'> & {
  /** The bot the owner's "Name: …" switched the chat to, resolved at intake. */
  switchesToBotId: BotId | null;
  /** A bot's answer to the owner's own message: not counted as one of its sends. */
  isReply: boolean;
  /**
   * Whom it @-mentions and who wrote the message it replies to, by phone
   * number where the runner knows it: what tells whether a group's message
   * speaks to the number. Read at intake only, never stored.
   */
  mentions: readonly string[];
  quotedSenderId: string | null;
};

/**
 * Where an owner's message falls in their chat, read from the stored
 * messages once the batch is in: the chat's bot at it (the last switch at
 * or before it, else the number's default; null for none) and the `seq` its
 * conversation starts at (the later of the last `/new` and the last switch,
 * '0' for neither).
 */
export interface WhatsappChatPlace {
  botId: BotId | null;
  startsAt: string;
}

/** A message intake just stored: its row, its order, and for the owner's, its place. */
export type WhatsappStoredMessage = WhatsappMessageDraft & {
  id: string;
  seq: string;
  place: WhatsappChatPlace | null;
};

/** One chat of a number, as the bots list them: its last message and how many there are. */
export interface WhatsappChat {
  accountId: string;
  chatId: string;
  chatKind: WhatsappChatKind;
  chatName: string | null;
  messageCount: number;
  last: WhatsappMessage;
}

/** A chat the number's device says it can be reached in, before any message there. */
export interface WhatsappKnownChat {
  chatId: string;
  chatKind: WhatsappChatKind;
  chatName: string | null;
}

/** Where a message goes: a chat the number has, or a new direct chat with a phone number. */
export interface WhatsappChatTarget {
  chatId: string;
  chatKind: WhatsappChatKind;
  chatName: string | null;
  /** The number has no message in this chat yet. */
  isNew: boolean;
}
