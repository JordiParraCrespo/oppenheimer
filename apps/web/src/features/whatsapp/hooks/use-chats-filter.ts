import type { WhatsappChatsQuery } from '@oppenheimer/frontend-consumer';
import {
  WHATSAPP_CHATS_PAGE_SIZE,
  type WhatsappChatsBy,
} from '@oppenheimer/shared/schemas/whatsapp';
import { getRouteApi } from '@tanstack/react-router';
import { useMemo } from 'react';
import {
  type ChatTab,
  chatsQueryWords,
  type WhatsappChatsSearch,
} from '@/features/whatsapp/lib/chats-search';

const numberRoute = getRouteApi('/_authenticated/settings/whatsapp_/$accountId');

/**
 * The tab, words, answerer and page a number's chats are narrowed to, read
 * from the page's search and written back to it in place: a filter is not a
 * page to go Back to. Narrowing again goes back to the first page. `query`
 * is the page the API is asked for, one identity per narrowing, so a section
 * can defer it and keep the page on screen while the next one loads.
 */
export function useChatsFilter() {
  const search: WhatsappChatsSearch = numberRoute.useSearch();
  const navigate = numberRoute.useNavigate();
  const write = (patch: WhatsappChatsSearch) =>
    navigate({ search: (previous) => ({ ...previous, ...patch }), replace: true });

  const filter = {
    tab: search.tab ?? ('group' as ChatTab),
    query: search.q ?? '',
    by: (search.by ?? 'all') as WhatsappChatsBy,
    page: search.page ?? 1,
  };
  const query = useMemo<WhatsappChatsQuery>(
    () => ({
      tab: filter.tab,
      by: filter.by,
      q: chatsQueryWords(filter.query),
      page: filter.page,
      limit: WHATSAPP_CHATS_PAGE_SIZE,
    }),
    [filter.tab, filter.by, filter.query, filter.page],
  );

  return {
    filter,
    query,
    setTab: (tab: ChatTab) => write({ tab: tab === 'group' ? undefined : tab, page: undefined }),
    setQuery: (query: string) => write({ q: query.trim() ? query : undefined, page: undefined }),
    setBy: (by: WhatsappChatsBy) => write({ by: by === 'all' ? undefined : by, page: undefined }),
    setPage: (page: number) => write({ page: page <= 1 ? undefined : page }),
    /** Back to everything on the tab: no words, anyone or no one. */
    clear: () => write({ q: undefined, by: undefined, page: undefined }),
  };
}
