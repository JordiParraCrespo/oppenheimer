import {
  type BotEntity,
  WhatsappAccountEntity,
  WhatsappChatRouteEntity,
  type WhatsappChatsPage,
} from '@oppenheimer/frontend-consumer';
import type { OppenheimerApp } from '@oppenheimer/frontend-core';
import { OppenheimerProvider } from '@oppenheimer/frontend-core/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { Suspense } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { WhatsappChats } from '../tables/whatsapp-chats-table/whatsapp-chats-table';

/**
 * A bulk answer finishes with the ticks it was sent for and no others. What
 * breaks this: its success clearing a chat ticked while it was on its way, or
 * one ticked again since; a failure dropping a tick; or the ticks going first
 * (a narrowing, an untick) and taking the write's failure, or its hold on a
 * second bulk answer, with them.
 *
 * Driven through the product package's own hooks into a repository whose
 * writes answer when a spec says.
 */

vi.mock('react-i18next', async (importOriginal) => ({
  ...(await importOriginal<typeof import('react-i18next')>()),
  useTranslation: () => ({
    t: (key: string, values?: Record<string, unknown>) =>
      values ? `${key} ${JSON.stringify(values)}` : key,
    i18n: { language: 'en', resolvedLanguage: 'en' },
  }),
}));

vi.mock('@tanstack/react-router', () => ({
  getRouteApi: () => ({ useSearch: () => ({}), useNavigate: () => () => {} }),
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

const NAMES = ['A', 'B', 'C'];

const page: WhatsappChatsPage = {
  rows: NAMES.map(
    (name) => new WhatsappChatRouteEntity('acc', `${name}@g.us`, 'group', name, 1, null, null),
  ),
  total: NAMES.length,
  page: 1,
  limit: 25,
  pages: 1,
  facets: {
    tabCounts: { group: NAMES.length, person: 0 },
    byCounts: { all: NAMES.length, answered: 0, none: NAMES.length, default: 0, bots: new Map() },
    count: NAMES.length,
    answeredCount: 0,
  },
};

interface Write {
  chatIds: readonly string[];
  land: () => Promise<void>;
  refuse: () => Promise<void>;
}

/** Every bulk answer sent, in order. */
let writes: Write[];

/** Long enough for an answer, its callbacks and the re-read to run. */
const settled = () => new Promise((resolve) => setTimeout(resolve, 20));

const whatsapp = {
  findChats: async () => page,
  routeChats: (_accountId: string, chatIds: readonly string[]) =>
    new Promise((resolve, reject) => {
      const answer = (run: () => void) => () =>
        act(async () => {
          run();
          await settled();
        });
      writes.push({
        chatIds,
        land: answer(() => resolve([])),
        refuse: answer(() => reject(new Error('refused'))),
      });
    }),
};

const kernel = { container: { get: () => whatsapp } } as unknown as OppenheimerApp;

async function openChats(bots: readonly BotEntity[] = []) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <OppenheimerProvider app={kernel}>
        <Suspense>
          <WhatsappChats account={account} bots={bots} />
        </Suspense>
      </OppenheimerProvider>
    </QueryClientProvider>,
  );
  await screen.findByText('A');
}

const box = (name: string) =>
  screen.getByRole('checkbox', {
    name: `settings.whatsapp.chats.selectLabel {"chat":"${name}"}`,
  });
const ticked = () => NAMES.filter((name) => box(name).getAttribute('aria-checked') === 'true');
const toggle = (name: string) => fireEvent.click(box(name));
const applyButton = () => screen.getByRole('button', { name: 'settings.whatsapp.chats.apply' });
const apply = () =>
  act(async () => {
    fireEvent.click(applyButton());
    await settled();
  });
/** Pick the other tab: a narrowing, which clears the ticks. */
const narrow = () =>
  fireEvent.click(screen.getByRole('button', { name: /settings\.whatsapp\.chats\.tabs\.person/ }));

beforeEach(() => {
  writes = [];
});

afterEach(cleanup);

describe('a bulk answer over the ticked chats', () => {
  it('unticks what it was sent for and keeps a chat ticked while it was on its way', async () => {
    await openChats();
    toggle('A');
    await apply();
    toggle('B');
    expect(writes[0].chatIds).toEqual(['A@g.us']);

    await writes[0].land();
    expect(ticked()).toEqual(['B']);
  });

  it('keeps every tick and says why when it is refused', async () => {
    await openChats();
    toggle('A');
    await apply();
    toggle('B');

    await writes[0].refuse();
    expect(ticked()).toEqual(['A', 'B']);
    expect(screen.getByRole('alert')).toBeTruthy();

    await apply();
    expect(writes[1].chatIds).toEqual(['A@g.us', 'B@g.us']);
  });

  it('keeps a chat it was sent for that was unticked and ticked again since', async () => {
    await openChats();
    toggle('A');
    toggle('B');
    await apply();
    toggle('A');
    toggle('A');

    await writes[0].land();
    expect(ticked()).toEqual(['A']);
  });

  it('leaves the ticks made after a narrowing cleared its own', async () => {
    await openChats();
    toggle('A');
    await apply();
    narrow();
    expect(ticked()).toEqual([]);
    toggle('C');

    await writes[0].land();
    expect(ticked()).toEqual(['C']);
  });

  it('holds the next bulk answer until it settles, even once its ticks are gone', async () => {
    await openChats();
    toggle('A');
    await apply();
    toggle('A');
    toggle('A');
    expect(applyButton().hasAttribute('disabled')).toBe(true);

    await writes[0].land();
    expect(applyButton().hasAttribute('disabled')).toBe(false);
  });

  it('says it was refused even once its ticks are gone', async () => {
    await openChats();
    toggle('A');
    await apply();
    narrow();

    await writes[0].refuse();
    expect(screen.getByRole('alert')).toBeTruthy();
  });

  it('starts the next selection from the default bot, and Clear takes the failure with the ticks', async () => {
    const picked = () =>
      screen.getByRole('button', { name: 'settings.whatsapp.chats.answerWith' }).textContent;
    await openChats([{ id: 'bot-1', name: 'Feynman' } as BotEntity]);
    toggle('A');
    const byDefault = picked();
    fireEvent.click(screen.getByRole('button', { name: 'settings.whatsapp.chats.answerWith' }));
    fireEvent.click(await screen.findByRole('option', { name: 'Feynman' }));
    expect(picked()).toContain('Feynman');
    await apply();
    await writes[0].refuse();

    fireEvent.click(screen.getByRole('button', { name: 'settings.whatsapp.chats.clear' }));
    expect(screen.queryByRole('alert')).toBeNull();
    expect(ticked()).toEqual([]);
    toggle('B');
    expect(picked()).toBe(byDefault);
  });
});
