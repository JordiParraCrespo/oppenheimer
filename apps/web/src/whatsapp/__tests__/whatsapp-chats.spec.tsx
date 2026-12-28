import {
  WhatsappAccountEntity,
  WhatsappChatRouteEntity,
  type WhatsappChatsPage,
  type WhatsappChatsQuery,
} from '@oppenheimer/frontend-consumer';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { WhatsappChats } from '../tables/whatsapp-chats-table/whatsapp-chats-table';

/**
 * A number's chats in Settings draw one page the API answers: they ask for
 * the narrowing the address holds, print the API's range and total in the
 * foot, offer a way out when a search hid every chat, keep a refetch's
 * failure beside the rows, and draw the reader's own chat where the API puts
 * it. What the API answers (filters, counts, order) is its integration spec;
 * the first failure's Try again is `QueryState`'s, in `WhatsappNumber`.
 */

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, values?: Record<string, unknown>) =>
      values ? `${key} ${JSON.stringify(values)}` : key,
    i18n: { language: 'en', resolvedLanguage: 'en' },
  }),
  initReactI18next: { type: '3rdParty', init: () => {} },
}));

const state = vi.hoisted(() => ({
  search: {} as Record<string, unknown>,
  navigate: vi.fn(),
  asked: [] as unknown[],
  page: null as unknown,
  error: null as Error | null,
}));

vi.mock('@tanstack/react-router', () => ({
  getRouteApi: () => ({
    useSearch: () => state.search,
    useNavigate: () => state.navigate,
  }),
}));

vi.mock('@oppenheimer/frontend-consumer/react', () => ({
  useSuspenseWhatsappChats: (_accountId: string, query: unknown) => {
    state.asked.push(query);
    return { data: state.page, error: state.error };
  },
  useRouteWhatsappChats: () => ({ mutate: vi.fn(), isPending: false, error: null, reset: vi.fn() }),
}));

const account = new WhatsappAccountEntity(
  'acc',
  'host',
  'Spare',
  'connected',
  true,
  '34600000000@s.whatsapp.net',
  null,
  null,
  null,
  null,
  '2026-10-01T09:00:00Z',
  null,
  '+34600111222',
);

function chat(id: string, isOwner = false): WhatsappChatRouteEntity {
  return new WhatsappChatRouteEntity(
    'acc',
    isOwner ? '+34600111222' : `${id}@s.whatsapp.net`,
    'direct',
    isOwner ? null : `Chat ${id}`,
    1,
    new Date('2026-12-01T09:00:00Z'),
    null,
    'ok',
    isOwner,
  );
}

function page(overrides: Partial<WhatsappChatsPage>): WhatsappChatsPage {
  return {
    rows: [],
    total: 0,
    page: 1,
    limit: 25,
    pages: 1,
    facets: {
      tabCounts: { group: 0, person: 0 },
      byCounts: { all: 0, answered: 0, none: 0, default: 0, bots: new Map() },
      count: 0,
      answeredCount: 0,
    },
    ...overrides,
  };
}

const facets = (count: number) => ({
  tabCounts: { group: 0, person: count },
  byCounts: { all: count, answered: 0, none: count, default: 0, bots: new Map() },
  count,
  answeredCount: 0,
});

beforeEach(() => {
  state.search = {};
  state.navigate = vi.fn();
  state.asked = [];
  state.error = null;
});

afterEach(cleanup);

describe('WhatsappChats', () => {
  it('asks the API for the tab, the words, who answers and the page the address holds', () => {
    state.search = { tab: 'person', q: '  ana  ', by: 'none', page: 2 };
    state.page = page({});

    render(<WhatsappChats account={account} bots={[]} />);

    expect(state.asked.at(-1)).toEqual({
      tab: 'person',
      by: 'none',
      q: 'ana',
      page: 2,
      limit: 25,
    } satisfies WhatsappChatsQuery);
  });

  it('prints the page the API answered and its total in the foot, and moves on from it', () => {
    state.search = { page: 2 };
    state.page = page({
      rows: Array.from({ length: 25 }, (_, i) => chat(String(i))),
      total: 60,
      page: 2,
      pages: 3,
      facets: facets(60),
    });

    render(<WhatsappChats account={account} bots={[]} />);

    expect(
      screen.getByText('settings.whatsapp.chats.range {"from":26,"to":50,"count":60}'),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'settings.whatsapp.chats.next' }));
    const write = state.navigate.mock.calls[0]?.[0] as {
      search: (previous: object) => object;
    };
    expect(write.search({ tab: 'person' })).toEqual({ tab: 'person', page: 3 });
  });

  it('says a search hid every chat and clears the words and the filter, keeping the tab', () => {
    state.search = { tab: 'person', q: 'zzz', by: 'none' };
    state.page = page({ facets: facets(5) });

    render(<WhatsappChats account={account} bots={[]} />);

    expect(screen.getByText('settings.whatsapp.chats.noMatch')).toBeTruthy();
    expect(screen.queryByText('settings.whatsapp.chats.emptyTitle')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'settings.whatsapp.chats.clearFilters' }));
    const write = state.navigate.mock.calls[0]?.[0] as {
      search: (previous: object) => object;
    };
    expect(write.search(state.search)).toEqual({
      tab: 'person',
      q: undefined,
      by: undefined,
      page: undefined,
    });
  });

  it('tells a number with no chats yet so, with nothing to clear', () => {
    state.page = page({});

    render(<WhatsappChats account={account} bots={[]} />);

    expect(screen.getByText('settings.whatsapp.chats.emptyTitle')).toBeTruthy();
    expect(
      screen.queryByRole('button', { name: 'settings.whatsapp.chats.clearFilters' }),
    ).toBeNull();
  });

  it('keeps a refetch that failed on screen beside the rows it still has', () => {
    state.page = page({ rows: [chat('1')], total: 1, facets: facets(1) });
    state.error = new Error('offline');

    render(<WhatsappChats account={account} bots={[]} />);

    expect(screen.getByRole('alert')).toBeTruthy();
    expect(screen.getByText('Chat 1')).toBeTruthy();
  });

  it('draws the reader’s own chat where the API lists it, with their number and no tick', () => {
    state.search = { tab: 'person' };
    state.page = page({ rows: [chat('own', true), chat('1')], total: 2, facets: facets(2) });

    render(<WhatsappChats account={account} bots={[]} />);

    const own = screen.getByTestId('whatsapp-owner-chat');
    expect(own.textContent).toContain('+34600111222');
    expect(own.querySelector('[role="checkbox"]')).toBeNull();
  });
});
