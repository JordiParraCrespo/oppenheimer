import { isChannelStop } from '@oppenheimer/shared';
import type { WhatsappMessageDraft } from './whatsapp-message.types';
import { sameWhatsappNumber } from './whatsapp-number.policy';
import { isWhatsappVoiceNote } from './whatsapp-voice-note.policy';

/** What the owner's message asks of the chat's bot. `help` is answered with a fixed line. */
export type WhatsappOwnerCommand = 'message' | 'new' | 'stop' | 'help';

/** Those that reach the bot: `/help` is answered with a fixed line and wakes nothing. */
export type WhatsappWakingCommand = Exclude<WhatsappOwnerCommand, 'help'>;

/**
 * What a message a linked number received comes to:
 *
 * - `owner`: the confirmed owner wrote from their own number. `switchName`
 *   is the name a "Name: …" message starts with, still to be matched against
 *   their bots; `text` is then what follows it (empty for a bare "Name:").
 *   `voiceNote` is a voice note with no caption: its words are heard when
 *   the bot is woken, so `text` is empty until then.
 * - `ignore`: everything else, which is stored for the bots to read and
 *   nothing more: the number's own messages (`fromMe`, what is typed on the
 *   spare phone or what a bot sent), groups, the number's chat with itself,
 *   anyone who is not the owner, and everyone while no owner is confirmed.
 *   A stranger gets no line on WhatsApp.
 * - `held`: the owner wrote, but their number moved to another phone since
 *   they were last confirmed: stored, waking no one, until they
 *   confirm in Settings; told so at most once a day.
 */
export type WhatsappInboundAction =
  | {
      kind: 'owner';
      command: WhatsappOwnerCommand;
      text: string;
      switchName: string | null;
      voiceNote: boolean;
    }
  | { kind: 'held' }
  | { kind: 'ignore' };

/** What the account knows of who may talk: its own number and its confirmed owner's. */
export interface WhatsappInboundAccount {
  phone: string | null;
  ownerPhone: string | null;
  /** The owner's number moved to another phone since they were last confirmed. */
  isOwnerHeld?: boolean;
}

/** Sent at most once a day to a held owner, never anything a model wrote. */
export const WHATSAPP_OWNER_MOVED_LINE =
  'Your WhatsApp moved to a new phone. Confirm it is you in Oppenheimer, under Settings → WhatsApp, and I will answer again.';

/** The owner's `/help`; names the chat's bot when one answers. */
export function whatsappHelpLine(botName: string | null): string {
  const who = botName ? `${botName} answers here.` : 'No bot answers here yet.';
  return `${who} Write to me and I answer. "Name: …" talks to another of your bots; /new starts a fresh conversation; /stop stops what I am doing.`;
}

/** Sent when the owner writes and no Oppenheimer bot answers the chat. */
export const WHATSAPP_NO_BOT_LINE =
  'No bot answers here yet. Choose one in Oppenheimer, under Settings → WhatsApp.';

/** Sent once a batch, quoting the newest of the owner's messages that came late. */
export const WHATSAPP_LATE_LINE =
  'I was offline when you sent this, so I did not act on it. Send it again if you still need it.';

/** Sent when `/new` closed the conversation. */
export const WHATSAPP_NEW_LINE = 'Started a new conversation.';

/** Sent when `/stop` asked the running turn to stop. */
export const WHATSAPP_STOP_LINE = 'Stopping.';

/** Sent when a bare "Name:" switched the chat to that bot. */
export function whatsappSwitchedLine(botName: string): string {
  return `Now talking to ${botName}.`;
}

/** The commands, typed as the whole message, ignoring case. */
const COMMANDS: Readonly<Record<string, Exclude<WhatsappOwnerCommand, 'message'>>> = {
  '/new': 'new',
  '/stop': 'stop',
  '/help': 'help',
};

/**
 * "Shop: what sold?": a name of up to 80 characters, a colon, and the rest
 * (which may run over lines). Whether the name is a bot's is the resolver's
 * to say; one that is not leaves the message as it was written.
 */
const SWITCH = /^\s*([^:\n]{1,80}?)\s*:\s*(.*)$/s;

/** What one received message comes to, for an account that knows `account`. */
export function whatsappInboundAction(
  account: WhatsappInboundAccount,
  message: Pick<
    WhatsappMessageDraft,
    'chatId' | 'chatKind' | 'fromMe' | 'senderId' | 'text' | 'media'
  >,
): WhatsappInboundAction {
  if (message.fromMe || message.chatKind !== 'direct') return { kind: 'ignore' };
  if (account.phone !== null && message.chatId === account.phone) return { kind: 'ignore' };
  // The owner's own direct chat: the answer goes back where it came from.
  const owner = account.ownerPhone;
  if (
    owner === null ||
    !sameWhatsappNumber(message.senderId, owner) ||
    !sameWhatsappNumber(message.chatId, owner)
  ) {
    return { kind: 'ignore' };
  }
  if (account.isOwnerHeld) return { kind: 'held' };
  if (isWhatsappVoiceNote(message)) {
    return { kind: 'owner', command: 'message', text: '', switchName: null, voiceNote: true };
  }
  const text = message.text.trim() || (message.media ? `[${message.media}]` : '');
  if (!text) return { kind: 'ignore' };
  const lowered = text.toLowerCase();
  const command = Object.hasOwn(COMMANDS, lowered) ? COMMANDS[lowered] : undefined;
  if (command) return { kind: 'owner', command, text: '', switchName: null, voiceNote: false };
  const switched = SWITCH.exec(text);
  const name = switched?.[1]?.trim();
  if (switched && name) {
    return {
      kind: 'owner',
      command: 'message',
      text: switched[2]?.trim() ?? '',
      switchName: name,
      voiceNote: false,
    };
  }
  return { kind: 'owner', command: 'message', text, switchName: null, voiceNote: false };
}

/**
 * What a message in a chat the number allows (`WhatsappChatGrantEntity`)
 * comes to, for anyone but the owner in their own chat: `contact` wakes the
 * chat's bot with `text`, as a contact's turn; anything else is stored only.
 *
 * - In a person's chat, any message they write with words (a caption, or
 *   `[image]` for media without one).
 * - In a group, any message with words from anyone in it: allowing a group
 *   is asking its bot to take part in all of it, not only when @-mentioned
 *   or replied to, which left a group set to a bot looking unanswered.
 * - Never the number's own messages, its chat with itself, a chat it does
 *   not allow, or a voice note without a caption, which no one hears yet.
 *
 * `stop` is a person's message, in their own chat, that only asks the number
 * to stop writing to them (`isChannelStop`): it wakes no one, and the chat is
 * stopped until they write again. A group is never stopped this way.
 */
export type WhatsappContactAction =
  | { kind: 'contact'; text: string }
  | { kind: 'stop' }
  | { kind: 'ignore' };

/** Sent once, by the number itself, when a person asked it to stop writing to them. */
export const WHATSAPP_STOPPED_LINE = 'Okay, I will stop. Write here any time if you want me back.';

export function whatsappContactAction(
  account: WhatsappInboundAccount,
  allowed: boolean,
  message: Pick<
    WhatsappMessageDraft,
    'chatId' | 'chatKind' | 'fromMe' | 'senderId' | 'text' | 'media'
  >,
): WhatsappContactAction {
  if (!allowed || message.fromMe) return { kind: 'ignore' };
  const number = account.phone;
  if (number !== null && message.chatId === number) return { kind: 'ignore' };
  if (message.chatKind === 'direct' && !sameWhatsappNumber(message.senderId, message.chatId)) {
    return { kind: 'ignore' };
  }
  if (isWhatsappVoiceNote(message)) return { kind: 'ignore' };
  if (message.chatKind === 'direct' && isChannelStop(message.text)) return { kind: 'stop' };
  const text = message.text.trim() || (message.media ? `[${message.media}]` : '');
  return text ? { kind: 'contact', text } : { kind: 'ignore' };
}
