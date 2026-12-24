'use client';

import type { WhatsappChatsQuery } from '../modules/whatsapp';

export const whatsappKeys = {
  all: ['whatsapp'] as const,
  accounts: () => [...whatsappKeys.all, 'accounts'] as const,
  /** Every page of a number's chats, whatever the narrowing: what a change of who answers refreshes. */
  chats: (accountId: string) => [...whatsappKeys.all, 'chats', accountId] as const,
  chatsPage: (accountId: string, query: WhatsappChatsQuery) =>
    [...whatsappKeys.chats(accountId), query] as const,
};
