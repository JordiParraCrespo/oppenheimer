import { SidebarProvider } from '@oppenheimer/design-system-web';
import { BotDocumentEntity } from '@oppenheimer/frontend-consumer';
import {
  botConversation,
  botEntity,
  botMessage,
  checkBackEvent,
  sessionEntity,
  sessionEvent,
} from '@oppenheimer/frontend-consumer/testing';
import { activeAccountStore } from '@oppenheimer/frontend-core';
import { OppenheimerProvider } from '@oppenheimer/frontend-core/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { type ReactNode, Suspense } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { kernelResolving } from '../../__tests__/support/kernel';
import { BotChat } from '../screens/bot-chat/bot-chat-pane/bot-chat-pane';

/**
 * What stands beside a bot's chat, or over it in a narrow window. What breaks
 * this: a chat nobody sees that still takes a `y` for its approval or an
 * Escape for its turn, a phone with no way to the sidebar while something
 * covers the chat, a face that brings back the feed and not the panel, or a
 * copy that failed after its panel closed and said nothing.
 */

vi.mock('react-i18next', async (importOriginal) => ({
  ...(await importOriginal<typeof import('react-i18next')>()),
  useTranslation: () => ({ t: (key: string) => key, i18n: { resolvedLanguage: 'en' } }),
}));
vi.mock('@tanstack/react-router', () => ({
  useNavigate: () => () => undefined,
  useRouterState: () => '/bots/bot-1',
  Link: ({ children }: { children?: ReactNode }) => <a href="/">{children}</a>,
}));
// The conversation has its own specs: here it is only what its head and its reach are.
vi.mock('../bot-chat-body/bot-chat-body', () => ({
  BotChatBody: ({ head, dropsOn }: { head: ReactNode; dropsOn: string }) => (
    <main data-drops-on={dropsOn}>{head}</main>
  ),
}));

activeAccountStore.setState({ accountId: 'account-1' });

const AT = new Date('2026-12-29T09:00:00Z');
const duplicate = vi.fn(async (_id: string) => {
  throw Object.assign(new Error('down'), { status: 500 });
});
const bots = {
  findById: async () => botEntity({ id: 'bot-1', name: 'Juno', homeHostId: null }),
  findActivity: async () => ({ working: [], waitingOnYou: [] }),
  findConversation: async () =>
    botConversation(
      [
        botMessage({ id: 'e1', role: 'event', event: checkBackEvent(), createdAt: AT }),
        botMessage({
          id: 'e2',
          role: 'event',
          event: sessionEvent({ sessionId: 'session-1' }),
          createdAt: AT,
        }),
      ],
      [],
    ),
  findFollowUps: async () => ({ followUps: [], total: 0 }),
  findRoutines: async () => ({ items: [], total: 0, page: 1, limit: 3, pages: 1 }),
  findDocuments: async () => [new BotDocumentEntity('soul', 'You are Juno.', 7, 'user', AT)],
  findMemory: async () => [],
  findSkills: async () => [],
  duplicate,
};
const app = kernelResolving((token) => {
  if (token === 'BotsRepository') return bots;
  if (token === 'ErrorReportingService') return { capture: () => undefined };
  return { findAll: async () => [], findById: async () => sessionEntity() };
});

let width: number;
let queryClient: QueryClient;
const open = async () => {
  render(
    <QueryClientProvider client={queryClient}>
      <OppenheimerProvider app={app}>
        <SidebarProvider>
          <Suspense>
            <BotChat botId="bot-1" session={() => null} />
          </Suspense>
        </SidebarProvider>
      </OppenheimerProvider>
    </QueryClientProvider>,
  );
  await screen.findByRole('main');
};
const face = () => screen.getByRole('button', { name: /^Juno/ });
const panel = () => screen.queryByRole('complementary', { name: 'bots.chat.panel.label' });
const dropsOn = () => screen.getByRole('main').dataset.dropsOn;
const feed = () => screen.findByRole('region', { name: 'bots.chat.panel.feed.title' });
const openFeed = async () =>
  fireEvent.click(await screen.findByRole('button', { name: 'bots.chat.panel.allActivity' }));

beforeEach(() => {
  width = 1440;
  localStorage.clear();
  vi.stubGlobal('matchMedia', (query: string) => {
    const [, bound, size, unit] = /(min|max)-width: ([\d.]+)(rem|px)/.exec(query) ?? [];
    const edge = Number(size) * (unit === 'rem' ? 16 : 1);
    return {
      matches: bound === 'min' ? width >= edge : bound === 'max' && width <= edge,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    };
  });
  queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
});

afterEach(() => {
  cleanup();
  queryClient.clear();
  duplicate.mockClear();
  vi.unstubAllGlobals();
});

describe('BotChat', () => {
  it('leaves the page to the chat beside its panel, and not under it', async () => {
    await open();
    expect(panel()).not.toBeNull();
    expect(dropsOn()).toBe('pane');
    cleanup();

    width = 1024;
    await open();
    expect(dropsOn()).toBe('pane');
    fireEvent.click(face());
    expect(panel()).not.toBeNull();
    expect(dropsOn()).toBe('box');
  });

  it('keeps a way to the sidebar on whatever covers the chat', async () => {
    width = 1024;
    await open();
    fireEvent.click(face());
    const toggleIn = (part: HTMLElement) =>
      within(part).getByRole('button', { name: 'nav.toggleSidebar' });
    toggleIn(panel() as HTMLElement);
    await openFeed();
    toggleIn(await feed());
    fireEvent.click(screen.getByRole('button', { name: 'bots.chat.panel.feed.close' }));
    const rows = document.querySelectorAll<HTMLElement>('button[data-slot="activity-panel-row"]');
    for (const row of rows) if (!screen.queryByRole('region')) fireEvent.click(row);
    toggleIn(await screen.findByRole('region', { name: 'session-1' }));
  });

  it('opens a file beside the chat, gives it the chat’s room when asked, and back', async () => {
    await open();
    fireEvent.click(screen.getByRole('button', { name: 'bots.chat.panel.tabs.files' }));
    const row = await screen.findByRole('button', { name: /SOUL\.md/ });
    row.focus();
    fireEvent.click(row);
    const editor = await screen.findByRole('region', { name: 'SOUL.md' });
    const inEditor = (name: string) => within(editor).findByRole('button', { name });
    expect(dropsOn()).toBe('pane');
    fireEvent.click(await inEditor('bots.chat.file.hideChat'));
    // Nobody sees the chat now: nothing may land in it.
    expect(dropsOn()).toBe('box');
    fireEvent.click(await inEditor('bots.chat.file.showChat'));
    expect(dropsOn()).toBe('pane');
    fireEvent.click(await inEditor('bots.chat.file.close'));
    expect(screen.queryByRole('region', { name: 'SOUL.md' })).toBeNull();
    await waitFor(() => expect(document.activeElement).toBe(row));
  });

  it('opens the panel from the face, never the feed that stood in its place', async () => {
    await open();
    await openFeed();
    await feed();
    fireEvent.click(face());
    expect(panel()).toBeNull();
    fireEvent.click(face());
    expect(panel()).not.toBeNull();
    expect(screen.queryByRole('region')).toBeNull();
  });

  it('says a copy failed though its panel closed, until it is dismissed', async () => {
    await open();
    fireEvent.click(screen.getByRole('button', { name: 'bots.chat.actions' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'bots.chat.duplicate' }));
    fireEvent.click(face());
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('bots.chat.duplicateFailed');
    expect(duplicate).toHaveBeenCalledExactlyOnceWith('bot-1');
    fireEvent.click(within(alert).getByRole('button'));
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
  });
});
