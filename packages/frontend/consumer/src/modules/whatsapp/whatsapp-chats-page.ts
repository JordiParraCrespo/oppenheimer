import type { WhatsappChatsBy, WhatsappChatTab } from '@oppenheimer/shared/schemas/whatsapp';
import type { WhatsappChatRouteEntity } from './whatsapp-chat-route.entity';

/** A page of a number's chats as asked: one kind (both when absent), who answers, the words, the page. */
export interface WhatsappChatsQuery {
  tab?: WhatsappChatTab;
  by: WhatsappChatsBy;
  /** Words, each to be found in a chat's name, a person's number or its id, case aside. */
  q: string;
  /** A bot chats are being added to: its own, and the owner's, are left out. */
  except?: string;
  page: number;
  limit: number;
}

/**
 * What picking each narrowing would leave, as the API counted it: each tab
 * with the words applied, each "who answers" with the words and the tab
 * applied, and the number's chats in all, and those answered at all.
 */
export interface WhatsappChatsFacets {
  tabCounts: Record<WhatsappChatTab, number>;
  byCounts: {
    all: number;
    answered: number;
    none: number;
    default: number;
    /** Chats each bot answers by name; a bot not here answers none. */
    bots: ReadonlyMap<string, number>;
  };
  count: number;
  answeredCount: number;
}

/** One page of a number's chats, where it sits in the narrowed list, and the counts the list draws. */
export interface WhatsappChatsPage {
  rows: WhatsappChatRouteEntity[];
  /** The narrowed chats in all, every page. */
  total: number;
  /** The page answered: the last one when the page asked for is past the end. */
  page: number;
  limit: number;
  pages: number;
  facets: WhatsappChatsFacets;
}

/** How many chats a "who answers" choice leaves: `all`, `answered`, `none`, `default` or a bot's id. */
export function chatsLeftBy(facets: WhatsappChatsFacets, by: WhatsappChatsBy): number {
  const counts = facets.byCounts;
  if (by === 'all' || by === 'answered' || by === 'none' || by === 'default') return counts[by];
  return counts.bots.get(by) ?? 0;
}
