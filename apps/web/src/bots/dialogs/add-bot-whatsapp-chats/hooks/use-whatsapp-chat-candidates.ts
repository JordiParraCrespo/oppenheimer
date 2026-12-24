import type { WhatsappChatsQuery } from '@oppenheimer/frontend-consumer';
import {
  WHATSAPP_CHATS_MAX_LIMIT,
  type WhatsappChatTab,
} from '@oppenheimer/shared/schemas/whatsapp';
import { useDeferredValue, useMemo } from 'react';

/**
 * The page Add chats asks for: one tab, the settled words, anyone answering
 * but the bot itself (its chats and the owner's are left out by the API, so
 * the page and its total are the chats it can take), the first
 * `WHATSAPP_CHATS_MAX_LIMIT`. Deferred, so the list on screen stays
 * while the next one loads.
 */
export function useWhatsappChatCandidatesQuery(botId: string, tab: WhatsappChatTab, words: string) {
  const query = useMemo<WhatsappChatsQuery>(
    () => ({
      tab,
      by: 'all',
      q: words.trim(),
      except: botId,
      page: 1,
      limit: WHATSAPP_CHATS_MAX_LIMIT,
    }),
    [botId, tab, words],
  );
  const shown = useDeferredValue(query);
  return { query: shown, loading: shown !== query };
}
