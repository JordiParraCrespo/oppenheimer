import { Duration, Time } from '../time/index.js';

/**
 * A message sent this long before the control plane received it is late: the
 * host was offline, its runner restarted, or the channel retried. It is kept
 * as context and wakes no turn.
 */
export const CHANNEL_LATE_AFTER_MINUTES = 15;

/** Whether a message sent at `sentAt` and received at `receivedAt` is late. */
export function isLateChannelMessage(sentAt: Date, receivedAt: Date): boolean {
  return (
    Time.fromDate(receivedAt)
      .since(Time.fromDate(sentAt))
      .compareTo(Duration.minutes(CHANNEL_LATE_AFTER_MINUTES)) > 0
  );
}

/**
 * How many of its own messages in a row, with no one else writing between
 * them, a chat may hold before a bot may no longer write there first
 *: the chat has stopped answering.
 */
export const CHANNEL_UNANSWERED_AFTER = 3;

/**
 * Whether a chat stopped answering, from whether each of its last
 * `CHANNEL_UNANSWERED_AFTER` messages (or more) is the bot's own: all of
 * them are. A chat with fewer messages than that has not.
 */
export function isChannelUnanswered(lastAreOwn: readonly boolean[]): boolean {
  return lastAreOwn.length >= CHANNEL_UNANSWERED_AFTER && lastAreOwn.every(Boolean);
}

/**
 * The whole messages that ask to stop being written to, in the
 * languages the console speaks, normalized as `normalizeStop` does. A
 * message that only contains one ("stop by tomorrow?") is not one: a
 * whole-message match never stops a person who was talking. Carriers' other
 * keywords (CANCEL, END, QUIT) are left out: to a shop's bot, "cancel" is
 * about an order.
 */
const STOPS: ReadonlySet<string> = new Set([
  'stop',
  'stop it',
  'unsubscribe',
  'unsubscribe me',
  'optout',
  'opt out',
  'stop messaging me',
  'stop texting me',
  'stop writing to me',
  'stop writing me',
  'stop contacting me',
  'stop sending me messages',
  'dont message me',
  'do not message me',
  'dont text me',
  'do not text me',
  'dont write to me',
  'do not write to me',
  'dont contact me',
  'do not contact me',
  'leave me alone',
  'no more messages',
  'para',
  'parad',
  'basta',
  'baja',
  'darme de baja',
  'dame de baja',
  'deja de escribirme',
  'dejad de escribirme',
  'deja de mandarme mensajes',
  'deja de enviarme mensajes',
  'para de escribirme',
  'no me escribas',
  'no me escribas mas',
  'no me escribais',
  'no me mandes mensajes',
  'no me mandes mas mensajes',
  'no me envies mensajes',
  'no me contactes',
  'dejame en paz',
  'no quiero mas mensajes',
]);

/** Leading words that are only politeness: "please stop", "por favor, para". */
const POLITE = /^(?:please|pls|por favor|porfa|porfavor)\s+|\s+(?:please|pls|por favor|porfa)$/g;

/** Lower case, no accents, no punctuation or emoji, single spaces. */
function normalizeStop(text: string): string {
  return text
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[’']/g, '')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(POLITE, '')
    .trim();
}

/** Whether a message, as a whole, asks the number to stop writing. */
export function isChannelStop(text: string): boolean {
  return STOPS.has(normalizeStop(text));
}
