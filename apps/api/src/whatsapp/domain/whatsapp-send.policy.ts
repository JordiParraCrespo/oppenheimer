import type { WhatsappChat } from './whatsapp-message.types';

/**
 * The one chat a bot means: its id exactly, or else the one chat whose name
 * (a person, a group) matches what it wrote, ignoring case. A name two chats
 * share is no answer: the bot is told to use the id.
 */
export function pickWhatsappChat(
  chats: readonly WhatsappChat[],
  wanted: string,
): WhatsappChat | 'ambiguous' | null {
  const target = wanted.trim();
  const byId = chats.find((chat) => chat.chatId === target);
  if (byId) return byId;
  const lowered = target.toLowerCase();
  const named = chats.filter((chat) => chat.chatName?.toLowerCase() === lowered);
  if (named.length === 1) return named[0] ?? null;
  if (named.length > 1) return 'ambiguous';
  const partial = chats.filter((chat) => chat.chatName?.toLowerCase().includes(lowered));
  if (partial.length === 1) return partial[0] ?? null;
  return partial.length > 1 ? 'ambiguous' : null;
}
