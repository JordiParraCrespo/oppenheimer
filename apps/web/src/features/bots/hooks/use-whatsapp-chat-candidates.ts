import type { WhatsappChatsQuery } from '@oppenheimer/frontend-consumer';
import {
  WHATSAPP_CHATS_MAX_LIMIT,
  type WhatsappChatTab,
} from '@oppenheimer/shared/schemas/whatsapp';
import { useDeferredValue, useMemo } from 'react';

/**
 * The page Add chats asks for: one tab, the settled words, anyone answering,
 * the first `WHATSAPP_CHATS_MAX_LIMIT`. Deferred, so the list on screen stays
 * while the next one loads.
 */
export function useWhatsappChatCandidatesQuery(tab: WhatsappChatTab, words: string) {
  const query = useMemo<WhatsappChatsQuery>(
    () => ({ tab, by: 'all', q: words.trim(), page: 1, limit: WHATSAPP_CHATS_MAX_LIMIT }),
    [tab, words],
  );
  const shown = useDeferredValue(query);
  return { query: shown, loading: shown !== query };
}
