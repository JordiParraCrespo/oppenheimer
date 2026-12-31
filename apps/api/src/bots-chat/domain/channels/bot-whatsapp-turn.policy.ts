import type { WhatsappChatKind } from '@oppenheimer/shared';
import type { BotMessageEntity, BotPendingMedia } from '../messages/bot-message.entity';
import { fenceUntrusted } from '../tools/bot-tool-text.policy';
import type { BotTurnEntity } from '../turns/bot-turn.entity';
import { type ChannelTurnProps, channelTurn } from './bot-channel-turn.policy';

/** What a message of the owner's on WhatsApp is, for the turn it queues. */
export interface BotWhatsappMessage {
  /** The conversation the WhatsApp chat is in with the bot. */
  conversationId: string;
  /** The linked number it came through. */
  whatsappAccountId: string;
  /** The stored `whatsapp_message` row: the turn's key, and what the reply quotes. */
  messageRowId: string;
  /** What the owner wrote, without a switch's "Name:" prefix. */
  text: string;
  /** An uncaptioned voice note: `text` is ignored, and the turn reads the note when it starts. */
  voiceNote: boolean;
  /** An image: `text` is its caption (or `[image]`), and the turn fetches the image when it starts. */
  image?: boolean;
  /** The words of the earlier message of the chat it replies to, or null (`channelTurn`). */
  repliesTo?: string | null;
}

/**
 * What a turn on the owner's uncaptioned voice note shows until the turn
 * reads the note, which its opening's `pendingMedia` says it must: never
 * matched on, so the owner typing it changes nothing. Queued with this rather
 * than heard first, so the turn takes its place among the owner's messages
 * at once, in the order they were sent.
 */
export const WHATSAPP_VOICE_NOTE_OPENING = '[voice note]';

/**
 * What the owner's uncaptioned image says on WhatsApp's side
 * (`whatsappInboundAction`): once the turn has the image itself, the
 * message carries it and needs no words.
 */
export const WHATSAPP_IMAGE_OPENING = '[image]';

/** What a WhatsApp message still has to read when its turn starts, if anything. */
function pendingMediaOf(message: { voiceNote?: boolean; image?: boolean }): BotPendingMedia | null {
  if (message.voiceNote) return { kind: 'whatsapp_voice_note' };
  if (message.image) return { kind: 'whatsapp_image' };
  return null;
}

/**
 * The key that makes the owner's WhatsApp message one turn however often it
 * is delivered: the stored message's own row, never the conversation, which
 * a `/new` or a switch in between would change. WhatsApp's own ids are up to
 * 128 characters and so is a chat's JID, so the key names the row (unique,
 * and the same on every delivery) to stay inside `bot_turn."sourceKey"`.
 */
export function whatsappSourceKey(message: {
  whatsappAccountId: string;
  messageRowId: string;
}): string {
  return `whatsapp:${message.whatsappAccountId}:${message.messageRowId}`;
}

/** The stored WhatsApp message a turn answers, from its key; null for a turn that answers none. */
export function whatsappMessageRowIdOf(sourceKey: string | null): string | null {
  return whatsappMessageOf(sourceKey)?.messageRowId ?? null;
}

/** The number and the stored message a turn answers, from its key; null for a turn that answers none. */
export function whatsappMessageOf(
  sourceKey: string | null,
): { whatsappAccountId: string; messageRowId: string } | null {
  const match = /^whatsapp:([0-9a-f-]{36}):([0-9a-f-]{36})$/.exec(sourceKey ?? '');
  return match?.[1] && match[2] ? { whatsappAccountId: match[1], messageRowId: match[2] } : null;
}

/** The turn the owner's message on WhatsApp queues, in the chat's own conversation. */
export function whatsappTurn(
  props: ChannelTurnProps,
  message: BotWhatsappMessage,
): { turn: BotTurnEntity; opening: BotMessageEntity } {
  return channelTurn(props, {
    origin: 'whatsapp',
    sourceKey: whatsappSourceKey(message),
    conversationId: message.conversationId,
    text: message.voiceNote ? WHATSAPP_VOICE_NOTE_OPENING : message.text,
    pendingMedia: pendingMediaOf(message),
    repliesTo: message.repliesTo ?? null,
  });
}

/** The most turns a person's chat the number allows is sent in an hour. */
export const WHATSAPP_CONTACT_TURNS_PER_HOUR = 20;

/**
 * The most turns a group the number allows is sent in an hour. Every line of
 * a group with words wakes its bot, so a group talks far more than a person:
 * at a person's cap a lively group would fall silent within minutes.
 */
export const WHATSAPP_GROUP_TURNS_PER_HOUR = 120;

const TURNS_PER_HOUR: Record<WhatsappChatKind, number> = {
  direct: WHATSAPP_CONTACT_TURNS_PER_HOUR,
  group: WHATSAPP_GROUP_TURNS_PER_HOUR,
};

/** The most turns a contact's chat of this kind is sent in an hour. */
export function whatsappTurnsPerHour(chatKind: WhatsappChatKind): number {
  return TURNS_PER_HOUR[chatKind];
}

/** What a contact wrote in a chat the number allows, for the turn it queues. */
export interface BotWhatsappContactMessage {
  conversationId: string;
  whatsappAccountId: string;
  messageRowId: string;
  chatKind: WhatsappChatKind;
  chatName: string | null;
  senderName: string | null;
  /** Who wrote it, as their phone number (`+34600111222`), or their JID when it is no number. */
  sender: string;
  text: string;
  /** An image: `text` is its caption (or `[image]`), and the turn fetches the image when it starts. */
  image?: boolean;
}

/**
 * A contact's message as the bot reads it: who wrote it, and in which group,
 * then what they wrote, all inside one `<whatsapp>` fence, since every word
 * of it (their name and the group's included) is theirs, not the owner's.
 */
export function whatsappContactOpening(message: BotWhatsappContactMessage): string {
  const who = message.senderName ? `${message.senderName} (${message.sender})` : message.sender;
  const where =
    message.chatKind === 'group' ? ` in the group "${message.chatName ?? 'unnamed'}"` : '';
  return fenceUntrusted('whatsapp', `${who} wrote${where}:\n${message.text}`);
}

/**
 * The turn a contact's message queues (`channelTurn` with `contact`): a
 * contact's turn on the owner's account, in the chat's own conversation,
 * keyed by the stored row as the owner's are, opened by what they wrote,
 * fenced.
 */
export function whatsappContactTurn(
  props: ChannelTurnProps,
  message: BotWhatsappContactMessage,
): { turn: BotTurnEntity; opening: BotMessageEntity } {
  return channelTurn(props, {
    origin: 'whatsapp',
    sourceKey: whatsappSourceKey(message),
    conversationId: message.conversationId,
    text: whatsappContactOpening(message),
    contact: message.chatKind,
    pendingMedia: pendingMediaOf(message),
  });
}
