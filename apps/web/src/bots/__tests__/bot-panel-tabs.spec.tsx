import {
  BotConversationEntity,
  BotMemoryFactEntity,
  BotSkillEntity,
  HostEntity,
} from '@oppenheimer/frontend-consumer';
import { botEntity, botPermissionsEntity } from '@oppenheimer/frontend-consumer/testing';
import { OppenheimerProvider } from '@oppenheimer/frontend-core/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { kernelResolving } from '../../__tests__/support/kernel';
import { BotActivityPanel } from '../screens/bot-chat/bot-chat-pane/bot-activity-panel/bot-activity-panel';

/**
 * Who the bot is at the panel's top, and the tab each icon opens. What breaks
 * this: a bot whose host is away reading as connected, a tab that draws
 * another's rows, an archived skill listed as one in use, a read that failed
 * drawn as an empty tab, a tab with no way to where it is changed, a head or
 * tabs that scroll away with the list, or a focus left under the panel.
 */

vi.mock('react-i18next', async (importOriginal) => ({
  ...(await importOriginal<typeof import('react-i18next')>()),
  useTranslation: () => ({ t: (key: string) => key, i18n: { resolvedLanguage: 'en' } }),
}));

const navigate = vi.hoisted(() => vi.fn());
vi.mock('@tanstack/react-router', () => ({
  useNavigate: () => navigate,
  useRouterState: () => '/bots/bot-1',
  Link: ({ to, params, ...props }: { to: string; params: { botId: string } }) => (
    <a href={to.replace('$botId', params.botId)} {...props} />
  ),
}));

const NOW = new Date('2026-12-29T09:00:00Z');
// Curie (lilac): a character with a clip for every mood.
const bot = botEntity({ id: 'bot-1', name: 'Juno', homeHostId: 'h1', avatarColor: 'lilac' });
const skill = (name: string, archivedAt: Date | null) =>
  new BotSkillEntity(
    name,
    name,
    `does ${name}`,
    '',
    true,
    true,
    'user',
    NOW,
    NOW,
    false,
    archivedAt,
  );

let working: string[];
let waitingOnYou: string[];
let online: boolean;
let findMemory: () => Promise<BotMemoryFactEntity[]>;
let queryClient: QueryClient;

const bots = {
  findActivity: async () => ({ working, waitingOnYou }),
  findConversation: async () => new BotConversationEntity([], [], 0),
  findFollowUps: async () => ({ followUps: [], total: 0 }),
  findRoutines: async () => ({ items: [], total: 0, page: 1, limit: 3, pages: 1 }),
  findPermissions: async () =>
    botPermissionsEntity([
      {
        name: 'send_mail',
        group: 'mail',
        description: '',
        asks: true,
        perCallOnly: false,
        decision: 'ask',
        set: null,
      },
    ]),
  findMemory: () => findMemory(),
  findSkills: async () => [skill('triage', null), skill('retired', NOW)],
};
const hosts = {
  findAll: async () => [new HostEntity('h1', 'mac', online, null, null, null, null, null, NOW)],
};
const app = kernelResolving((token) => {
  if (token === 'BotsRepository') return bots;
  if (token === 'HostsRepository') return hosts;
  if (token === 'ErrorReportingService') return { capture: () => undefined };
  return { findAll: async () => [] };
});

const onClose = vi.fn();
const open = ({ coversChat = false } = {}) =>
  render(
    <QueryClientProvider client={queryClient}>
      <OppenheimerProvider app={app}>
        <BotActivityPanel
          bot={bot}
          coversChat={coversChat}
          onDuplicate={() => undefined}
          onOpenFeed={() => undefined}
          onOpenSession={() => undefined}
          onClose={onClose}
        />
      </OppenheimerProvider>
    </QueryClientProvider>,
  );
const openTab = (tab: string) =>
  fireEvent.click(screen.getByRole('button', { name: `bots.chat.panel.tabs.${tab}` }));
const linksTo = (href: string) => document.querySelector(`a[href="${href}"]`) !== null;

beforeEach(() => {
  working = [];
  waitingOnYou = [];
  online = true;
  findMemory = async () => [
    new BotMemoryFactEntity(
      'f1',
      'Prefers squash merges',
      'user',
      'profile',
      'bot',
      'bot-1',
      NOW,
      NOW,
    ),
  ];
  queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
});

afterEach(() => {
  cleanup();
  queryClient.clear();
  onClose.mockClear();
});

describe('BotActivityPanel', () => {
  it('says the host is connected, the way to the profile, and closes', async () => {
    open();
    expect(await screen.findByText('bots.chat.panel.state.connected')).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Juno' })).toBeTruthy();
    expect(linksTo('/bots/bot-1/settings/profile')).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'bots.chat.panel.hide' }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('takes the focus where it covers the face that opened it, and nowhere else', () => {
    open();
    expect(document.activeElement).toBe(document.body);
    cleanup();
    open({ coversChat: true });
    expect(document.activeElement).toBe(
      screen.getByRole('button', { name: 'bots.chat.panel.hide' }),
    );
  });

  it('scrolls the list alone, under the face and the tabs', () => {
    open();
    const body = document.querySelector('[data-slot="activity-panel-body"]');
    expect(body).not.toBeNull();
    expect(body?.contains(screen.getByRole('heading', { name: 'Juno' }))).toBe(false);
    expect(
      body?.contains(screen.getByRole('button', { name: 'bots.chat.panel.tabs.memory' })),
    ).toBe(false);
  });

  it('opens the settings and asks before a delete, from its menu', async () => {
    open();
    fireEvent.click(screen.getByRole('button', { name: 'bots.chat.actions' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'bots.chat.settings' }));
    expect(navigate).toHaveBeenCalledWith({
      to: '/bots/$botId/settings/profile',
      params: { botId: 'bot-1' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'bots.chat.actions' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'bots.chat.delete' }));
    expect(await screen.findByRole('alertdialog')).toBeTruthy();
  });

  it('says the host is offline', async () => {
    online = false;
    open();
    expect(await screen.findByText('bots.chat.panel.state.offline')).toBeTruthy();
  });

  it('says it is working before anything about its host', async () => {
    working = ['bot-1'];
    open();
    expect(await screen.findByText('bots.chat.panel.state.working')).toBeTruthy();
    expect(screen.queryByText('bots.chat.panel.state.connected')).toBeNull();
  });

  /**
   * The face acts out the bot's state. What breaks this: a bot waiting on an
   * answer drawn at work, or one whose host is off drawn awake.
   */
  it.each([
    { state: 'at rest', set: () => undefined, mood: 'idle' },
    {
      state: 'working',
      set: () => {
        working = ['bot-1'];
      },
      mood: 'working',
    },
    {
      state: 'working and waiting on you',
      set: () => {
        working = ['bot-1'];
        waitingOnYou = ['bot-1'];
      },
      mood: 'needs',
    },
    {
      state: 'on a host that is off',
      set: () => {
        online = false;
      },
      mood: 'asleep',
    },
  ])('acts out a bot $state', async ({ set, mood }) => {
    set();
    open();
    await waitFor(() =>
      expect(document.querySelector('[data-slot="mascot"]')?.getAttribute('data-mood')).toBe(mood),
    );
  });

  it.each([
    ['permissions', 'bots.settings.permissions.groups.mail'],
    ['memory', 'Prefers squash merges'],
    ['skills', '/triage'],
  ])('draws %s and the way to change it', async (tab, row) => {
    open();
    openTab(tab);
    expect(await screen.findByText(row)).toBeTruthy();
    expect(linksTo(`/bots/bot-1/settings/${tab}`)).toBe(true);
    expect(screen.queryByText('/retired')).toBeNull();
  });

  it('says a tab could not be read, never that it is empty', async () => {
    findMemory = async () => {
      throw Object.assign(new Error('down'), { status: 500 });
    };
    open();
    openTab('memory');
    expect((await screen.findByRole('alert')).textContent).toContain(
      'bots.settings.memory.loadFailed',
    );
    expect(screen.queryByText('bots.chat.panel.noFacts')).toBeNull();
    openTab('skills');
    expect(await screen.findByText('/triage')).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
  });
});
