import { searchPage, searchText } from '@oppenheimer/frontend-web';
import {
  WHATSAPP_CHAT_TABS,
  WHATSAPP_CHATS_QUERY_MAX,
  type WhatsappChatTab,
  whatsappChatsBySchema,
} from '@oppenheimer/shared/schemas/whatsapp';
import { z } from 'zod';

/** A number's chats page shows groups or people, one at a time. */
export const CHAT_TABS = WHATSAPP_CHAT_TABS;
export type ChatTab = WhatsappChatTab;

/**
 * A number's chats page's search, so a narrowed list is a link: the tab, the
 * words, who answers (`answered`, `none`, `default`, or a bot's id; anything
 * else reads as anyone) and the page. Each default is written as no key.
 */
export const whatsappChatsSearchSchema = z.object({
  tab: z.enum(CHAT_TABS).optional().catch(undefined),
  q: searchText,
  by: whatsappChatsBySchema.optional().catch(undefined),
  page: searchPage,
});
export type WhatsappChatsSearch = z.infer<typeof whatsappChatsSearchSchema>;

/**
 * The words as the API takes them: at most `WHATSAPP_CHATS_QUERY_MAX` UTF-16
 * units, which are never fewer than the code points it counts, cut between
 * characters, so a pasted essay searches its start rather than failing the list.
 */
export function chatsQueryWords(query: string): string {
  let words = '';
  for (const character of query.trim()) {
    if (words.length + character.length > WHATSAPP_CHATS_QUERY_MAX) break;
    words += character;
  }
  return words;
}
