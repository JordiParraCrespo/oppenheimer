/**
 * A number's chats are read a page at a time (`useSuspenseWhatsappChats`),
 * each narrowing its own entry, and a change of who answers
 * (`useRouteWhatsappChats`) reads every page of that number again, since it
 * moves chats between filters and counts: it used to write its answer, then
 * the whole list, over the one cached list. The narrowing itself is the
 * API's (`whatsapp-chat-routes.integration.spec.ts`).
 */
import { OppenheimerProvider } from '@oppenheimer/frontend-core/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import { type ReactNode, Suspense } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { TOKENS } from '../../di/tokens';
import {
  type WhatsappChatAnswer,
  WhatsappChatRouteEntity,
  type WhatsappChatsPage,
  type WhatsappChatsQuery,
} from '../../modules/whatsapp';
import {
  useRouteWhatsappChats,
  useSuspenseWhatsappBotChats,
  useSuspenseWhatsappChats,
} from '../whatsapp.queries';
import { fakeKernel } from './fake-kernel';

function pageOf(names: string[]): WhatsappChatsPage {
  return {
    rows: names.map(
      (name) => new WhatsappChatRouteEntity('acc', `${name}@g.us`, 'group', name, 1, null, null),
    ),
    total: names.length,
    page: 1,
    limit: 25,
    pages: 1,
    facets: {
      tabCounts: { group: names.length, person: 0 },
      byCounts: { all: names.length, answered: 0, none: names.length, default: 0, bots: new Map() },
      count: names.length,
      answeredCount: 0,
    },
  };
}

type FindChats = (accountId: string, query: WhatsappChatsQuery) => Promise<WhatsappChatsPage>;

const groups: WhatsappChatsQuery = { tab: 'group', by: 'all', q: '', page: 1, limit: 25 };

function kernelFor(findChats: FindChats) {
  const routeChats = vi.fn(
    async (_accountId: string, _chatIds: readonly string[], _answer: WhatsappChatAnswer) => [],
  );
  const app = fakeKernel({
    [TOKENS.WhatsappRepository]: { findChats: vi.fn(findChats), routeChats },
  });
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  function wrapper({ children }: { children: ReactNode }) {
    return (
      <QueryClientProvider client={queryClient}>
        <OppenheimerProvider app={app}>
          <Suspense>{children}</Suspense>
        </OppenheimerProvider>
      </QueryClientProvider>
    );
  }
  return { wrapper, routeChats };
}

function setup(findChats: FindChats) {
  const { wrapper, routeChats } = kernelFor(findChats);
  const view = renderHook(
    ({ query }: { query: WhatsappChatsQuery }) => ({
      list: useSuspenseWhatsappChats('acc', query),
      route: useRouteWhatsappChats(),
    }),
    { wrapper, initialProps: { query: groups } },
  );
  return { ...view, routeChats };
}

const titles = (page: WhatsappChatsPage) => page.rows.map((row) => row.title);

describe('useSuspenseWhatsappChats', () => {
  // Breaks if a narrowing is not sent (the page for "padel" is the whole list
  // again), or two narrowings share one cache entry and draw each other's rows.
  it('reads each narrowing as its own page, from the API', async () => {
    const findChats = vi.fn<FindChats>(async (_id, query) =>
      pageOf(query.q ? ['Padel'] : ['Family', 'Padel']),
    );
    const { result, rerender } = setup(findChats);
    await waitFor(() => expect(result.current).not.toBeNull());
    expect(titles(result.current.list.data)).toEqual(['Family', 'Padel']);

    rerender({ query: { ...groups, q: 'padel' } });
    await waitFor(() => expect(titles(result.current.list.data)).toEqual(['Padel']));
    expect(findChats).toHaveBeenLastCalledWith('acc', { ...groups, q: 'padel' });
  });
});

describe('useSuspenseWhatsappBotChats', () => {
  // Breaks if the two reads are swapped, so a bot's page lists people under
  // groups, or if either reads every bot's chats rather than this one's.
  it('reads the groups and the people one bot answers, each as its own', async () => {
    const findChats = vi.fn<FindChats>(async (_id, query) =>
      pageOf(query.tab === 'group' ? ['Padel'] : ['Ana']),
    );
    const { wrapper } = kernelFor(findChats);
    const { result } = renderHook(() => useSuspenseWhatsappBotChats('acc', 'bot-1'), { wrapper });
    await waitFor(() => expect(result.current).not.toBeNull());

    expect(titles(result.current.groups)).toEqual(['Padel']);
    expect(titles(result.current.people)).toEqual(['Ana']);
    const first = { by: 'bot-1', q: '', page: 1, limit: 100 };
    expect(findChats.mock.calls).toEqual([
      ['acc', { ...first, tab: 'group' }],
      ['acc', { ...first, tab: 'person' }],
    ]);
  });
});

describe('useRouteWhatsappChats', () => {
  // Breaks if a change of who answers writes its own answer over the page
  // (the rows it named, not the page), or leaves the counts as they were.
  it('reads the page and its counts again once who answers changed', async () => {
    let answered = false;
    const findChats = vi.fn<FindChats>(async () => {
      const page = pageOf(['Family', 'Padel']);
      return answered ? { ...page, facets: { ...page.facets, answeredCount: 1 } } : page;
    });
    const { result, routeChats } = setup(findChats);
    await waitFor(() => expect(result.current).not.toBeNull());
    expect(result.current.list.data.facets.answeredCount).toBe(0);

    answered = true;
    await act(() =>
      result.current.route.mutateAsync({
        accountId: 'acc',
        chatIds: ['Family@g.us'],
        answer: { kind: 'default' },
      }),
    );

    expect(routeChats).toHaveBeenCalledWith('acc', ['Family@g.us'], { kind: 'default' });
    await waitFor(() => expect(result.current.list.data.facets.answeredCount).toBe(1));
    expect(titles(result.current.list.data)).toEqual(['Family', 'Padel']);
  });
});
