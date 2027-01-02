import {
  BotConversationEntity,
  BotDocumentEntity,
  BotMemoryFactEntity,
  BotSkillEntity,
  HostEntity,
} from '@oppenheimer/frontend-consumer';
import { botEntity, botPermissionsEntity } from '@oppenheimer/frontend-consumer/testing';
import { OppenheimerProvider } from '@oppenheimer/frontend-core/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { kernelResolving } from '../../__tests__/support/kernel';
import { BotActivityPanel } from '../screens/bot-chat/bot-chat-pane/bot-activity-panel/bot-activity-panel';
import { fileDraftId, fileDrafts } from '../screens/bot-chat/bot-chat-pane/lib/file-drafts';
import {
  keptMemoryDraft,
  memoryDrafts,
  NO_DRAFT,
} from '../screens/bot-chat/bot-chat-pane/lib/memory-draft';

/**
 * Who the bot is at the panel's top, and the tab each icon opens. What breaks
 * this: a bot whose host is away reading as connected, a tab that draws
 * another's rows, an archived skill listed as one in use, a read that failed
 * drawn as an empty tab, a head or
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
let findSkills: () => Promise<BotSkillEntity[]>;
let findDocuments: () => Promise<BotDocumentEntity[]>;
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
        reviewed: true,
      },
    ]),
  findMemory: () => findMemory(),
  findDocuments: () => findDocuments(),
  findSkills: () => findSkills(),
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
const onOpenFile = vi.fn();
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
          onOpenFile={onOpenFile}
          onAskInChat={() => undefined}
          onClose={onClose}
        />
      </OppenheimerProvider>
    </QueryClientProvider>,
  );
const openTab = (tab: string) =>
  fireEvent.click(screen.getByRole('button', { name: `bots.chat.panel.tabs.${tab}` }));
const opensMemory = () => {
  onOpenFile.mockClear();
  fireEvent.click(screen.getByRole('button', { name: /keepsakes\.memory/ }));
  return onOpenFile.mock.calls[0]?.[0] === 'memory';
};
const linksTo = (href: string) => document.querySelector(`a[href="${href}"]`) !== null;

beforeEach(() => {
  working = [];
  waitingOnYou = [];
  online = true;
  for (const file of ['soul', 'instructions', 'skill:triage', 'skill:new'] as const)
    fileDrafts.write(fileDraftId('bot-1', file), '');
  memoryDrafts.write('bot-1', '');
  findSkills = async () => [skill('triage', null), skill('retired', NOW)];
  findDocuments = async () => [
    new BotDocumentEntity('soul', 'You are Juno.', 7, 'user', NOW),
    new BotDocumentEntity('instructions', '', 1, 'bot', NOW),
  ];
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
  onOpenFile.mockClear();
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
    expect(body?.contains(screen.getByRole('button', { name: 'bots.chat.panel.tabs.files' }))).toBe(
      false,
    );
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

  it('draws the approval level and the tools under it', async () => {
    open();
    openTab('permissions');
    expect(screen.getByRole('group', { name: 'bots.chat.permission.label' })).toBeTruthy();
    expect(await screen.findByText('bots.settings.permissions.groups.mail')).toBeTruthy();
  });

  it('lists the files: a press opens one beside the chat, the memory too', async () => {
    open();
    openTab('files');
    fireEvent.click(await screen.findByRole('button', { name: /keepsakes\.soul/ }));
    expect(onOpenFile).toHaveBeenLastCalledWith('soul');
    fireEvent.click(screen.getByRole('button', { name: /INSTRUCTIONS\.md/ }));
    expect(onOpenFile).toHaveBeenLastCalledWith('instructions');
    expect(await screen.findByText('bots.settings.profile.keepsakes.memoryCaption')).toBeTruthy();
    expect(opensMemory()).toBe(true);
    expect(linksTo('/bots/bot-1/settings/skills')).toBe(true);
  });

  it('lists the skills in use, each a file of its own, and a new one', async () => {
    open();
    openTab('files');
    const triage = await screen.findByRole('button', { name: /^triage/ });
    expect(triage.textContent).toContain('does triage');
    fireEvent.click(triage);
    expect(onOpenFile).toHaveBeenLastCalledWith('skill:triage');
    fireEvent.click(screen.getByRole('button', { name: /skill\.new/ }));
    expect(onOpenFile).toHaveBeenLastCalledWith('skill:new');
    expect(screen.queryByText('retired')).toBeNull();
  });

  it('says that every skill is archived, not that there are none', async () => {
    findSkills = async () => [skill('retired', NOW)];
    open();
    openTab('files');
    expect(await screen.findByText('bots.chat.panel.allArchived')).toBeTruthy();
    expect(screen.queryByText('bots.chat.panel.noSkills')).toBeNull();
  });

  it('says that there are none yet', async () => {
    findSkills = async () => [];
    open();
    openTab('files');
    expect(await screen.findByText('bots.chat.panel.noSkills')).toBeTruthy();
  });

  // What breaks this: words typed in a skill that was archived since, with no way back to them.
  it('keeps the row of an archived skill that holds changes nobody saved', async () => {
    act(() => fileDrafts.write(fileDraftId('bot-1', 'skill:retired'), '1\n# retired\n\nMine.'));
    open();
    openTab('files');
    expect((await screen.findByRole('button', { name: /^retired/ })).textContent).toContain(
      'bots.settings.instructions.unsaved',
    );
    act(() => fileDrafts.write(fileDraftId('bot-1', 'skill:retired'), ''));
    expect(screen.queryByRole('button', { name: /^retired/ })).toBeNull();
  });

  it.each([
    ['skill:triage', /^triage/],
    ['skill:new', /skill\.new/],
  ] as const)('says that %s has changes nobody saved, and only it', async (file, row) => {
    act(() => fileDrafts.write(fileDraftId('bot-1', file), '1\n# triage\n\nHalf a line'));
    open();
    openTab('files');
    expect((await screen.findByRole('button', { name: row })).textContent).toContain(
      'bots.settings.instructions.unsaved',
    );
    expect(screen.getAllByText('bots.settings.instructions.unsaved')).toHaveLength(1);
  });

  // What breaks this: a draft kept on the device that nobody is reminded of.
  it.each([
    ['soul', 'bots.chat.file.instructionsNote'],
    ['instructions', 'bots.settings.profile.keepsakes.soulCaption'],
  ] as const)('says that the %s has changes nobody saved, and only it', async (file, other) => {
    act(() => fileDrafts.write(fileDraftId('bot-1', file), '7\nHalf a line'));
    open();
    openTab('files');
    expect(await screen.findAllByText('bots.settings.instructions.unsaved')).toHaveLength(1);
    expect(screen.getByText(other)).toBeTruthy();
  });

  it('says that the memory has changes nobody saved, in place of how many facts', async () => {
    const line = { content: 'Half a line', tier: 'profile' as const };
    act(() => memoryDrafts.write('bot-1', keptMemoryDraft({ ...NO_DRAFT, added: { mine: line } })));
    open();
    openTab('files');
    expect(await screen.findAllByText('bots.settings.instructions.unsaved')).toHaveLength(1);
    expect(screen.queryByText('bots.settings.profile.keepsakes.memoryCaption')).toBeNull();
  });

  it('keeps the way to the memory while the files, or the facts, are read', async () => {
    findDocuments = () => new Promise(() => {});
    open();
    openTab('files');
    expect(await screen.findByText('bots.settings.profile.keepsakes.memoryCaption')).toBeTruthy();
    cleanup();
    queryClient.clear();
    findMemory = () => new Promise(() => {});
    open();
    openTab('files');
    expect(opensMemory()).toBe(true);
  });

  // What breaks this: the cover drawn anew when the files arrive, which drops the focus.
  it('leaves the memory where it is when the files arrive', async () => {
    let arrive = () => {};
    const read = findDocuments;
    findDocuments = async () => {
      await new Promise<void>((resolve) => {
        arrive = resolve;
      });
      return read();
    };
    open();
    openTab('files');
    await screen.findByText('bots.settings.profile.keepsakes.memoryCaption');
    const cover = screen.getByRole('button', { name: /keepsakes\.memory/ });
    act(() => arrive());
    await screen.findByRole('button', { name: /keepsakes\.soul/ });
    expect(screen.getByRole('button', { name: /keepsakes\.memory/ })).toBe(cover);
  });

  it('says that the facts could not be read again, beside the ones it has', async () => {
    open();
    openTab('files');
    await screen.findByText('bots.settings.profile.keepsakes.memoryCaption');
    findMemory = async () => {
      throw Object.assign(new Error('down'), { status: 500 });
    };
    await act(() => queryClient.invalidateQueries());
    expect(await screen.findByText('bots.settings.memory.loadFailed')).toBeTruthy();
    expect(screen.getByText('bots.settings.profile.keepsakes.memoryCaption')).toBeTruthy();
  });

  // One read that fails must not take the files that were read with it.
  it('opens the files though the memory and the skills could not be read', async () => {
    findMemory = async () => {
      throw Object.assign(new Error('down'), { status: 500 });
    };
    findSkills = findMemory as never;
    open();
    openTab('files');
    fireEvent.click(await screen.findByRole('button', { name: /keepsakes\.soul/ }));
    expect(onOpenFile).toHaveBeenLastCalledWith('soul');
    expect(await screen.findByText('bots.settings.memory.loadFailed')).toBeTruthy();
    expect(opensMemory()).toBe(true);
    expect(await screen.findByText('bots.settings.skills.loadFailed')).toBeTruthy();
    findMemory = async () => [];
    fireEvent.click(screen.getAllByRole('button', { name: 'common.retry' })[0] as HTMLElement);
    expect(await screen.findByText('bots.settings.profile.keepsakes.blank')).toBeTruthy();
  });

  it('says the files could not be read, never that there are none', async () => {
    findDocuments = async () => {
      throw Object.assign(new Error('down'), { status: 500 });
    };
    open();
    openTab('files');
    expect((await screen.findByRole('alert')).textContent).toContain('bots.chat.file.loadFailed');
    expect(opensMemory()).toBe(true);
    openTab('permissions');
    expect(await screen.findByText('bots.settings.permissions.groups.mail')).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
  });
});
