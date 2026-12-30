import { projectEntity, sessionEntity } from '@oppenheimer/frontend-consumer/testing';
import { accountStorage, activeAccountStore } from '@oppenheimer/frontend-core';
import { cleanup, fireEvent, render as renderBare, screen, waitFor } from '@testing-library/react';
import type { ReactElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ConsoleDialogProvider } from '@/lib/console';
import { SessionTabs } from '../session-tabs/session-tabs';

// Device-local state is the tab's account's, kept under `<user id>:<key>`.
activeAccountStore.setState({ accountId: 'account-1' });

/**
 * The tabs over Sessions. Closing the tab on screen goes to its neighbour,
 * and closing the last goes to New session; a session deleted since its tab
 * was opened is left off once the list answers without it, while the page
 * on screen keeps its tab, drawn from the session itself, whatever the list
 * holds. A session's tab menu offers what its sidebar row's does. The
 * sessions and bots lists and the session writes are the product package's,
 * mocked here.
 */

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
  initReactI18next: { type: '3rdParty', init: () => {} },
}));

const lists = vi.hoisted(() => ({
  sessions: [] as { id: string }[],
  bots: [] as { id: string }[],
  /** Why the walk of the bots stopped short; null when it read every page. */
  botsShort: null as Error | null,
  detail: null as unknown,
  sessionsPending: false,
}));
const navigate = vi.hoisted(() => vi.fn());
const writes = vi.hoisted(() => ({ mute: vi.fn(), hide: vi.fn(), move: vi.fn() }));
const answers = vi.hoisted(() => ({ refusal: null as Error | null }));
const notifySuccess = vi.hoisted(() => vi.fn());

vi.mock('@oppenheimer/frontend-web', async (original) => ({
  ...(await original<typeof import('@oppenheimer/frontend-web')>()),
  notifySuccess,
}));

vi.mock('@oppenheimer/frontend-consumer/react', () => ({
  useSessions: ({ select }: { select: (list: { id: string }[]) => unknown }) =>
    lists.sessionsPending
      ? { data: undefined, isPending: true }
      : { data: select(lists.sessions), isPending: false },
  // The session on screen, as the page reads it: from the list's copy when
  // it holds one, else from what this test sets as the detail.
  useSession: (id: string) => ({
    data: lists.sessions.find((one) => one.id === id) ?? lists.detail ?? undefined,
  }),
  useBots: ({ select }: { select: (list: { id: string }[]) => unknown }) => ({
    data: select(lists.bots),
  }),
  useBotsStoppedShort: () => lists.botsShort,
  // Answers as the API does: with why not, or with nothing to say.
  useSetSessionsMuted: (options: { onSuccess: (answer: { reason: Error | null }) => void }) => ({
    mutate: (write: unknown) => {
      writes.mute(write);
      options.onSuccess({ reason: answers.refusal });
    },
  }),
  useSetSessionHidden: () => ({ mutate: writes.hide }),
  useMoveSession: (options: { onSuccess: (moved: { name: string }, write: unknown) => void }) => ({
    mutate: (write: unknown) => {
      writes.move(write);
      options.onSuccess({ name: 'New website' }, write);
    },
  }),
  useProjectsSnapshot: () => () => [],
}));

// Its search is held by `session-row-menu.spec.tsx`; this one offers one project.
vi.mock('../move-project-picker/move-project-picker', () => ({
  MoveProjectPicker: ({ onPick }: { onPick: (project: unknown) => void }) => (
    <button type="button" onClick={() => onPick(projectEntity('Console'))}>
      Console
    </button>
  ),
}));

vi.mock('@tanstack/react-router', () => ({
  Link: ({ to, params, ...props }: { to: string; params?: { sessionId: string } }) => (
    <a href={params ? `/sessions/${params.sessionId}` : to} {...props} />
  ),
  useNavigate: () => navigate,
}));

beforeEach(() => {
  // The drag layer asks whether the reader prefers reduced motion; jsdom has no media queries.
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: false,
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
});

afterEach(() => {
  cleanup();
  window.localStorage.clear();
  navigate.mockReset();
  lists.detail = null;
  lists.sessionsPending = false;
  lists.botsShort = null;
  for (const write of Object.values(writes)) write.mockReset();
  notifySuccess.mockReset();
  answers.refusal = null;
});

// The strip opens the console's dialogs (Share), mounted at the authenticated layout.
function render(ui: ReactElement) {
  return renderBare(<ConsoleDialogProvider>{ui}</ConsoleDialogProvider>);
}

const noBot = () => null;

/** A picked item shuts the menu; the next right-click waits until it has gone. */
async function shut() {
  await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());
}

function openFirst(...ids: string[]) {
  accountStorage.setItem(
    'oppenheimer.sessions.tabs',
    JSON.stringify(ids.map((id) => `session:${id}`)),
  );
}

describe('the tabs over Sessions', () => {
  it('goes to the neighbour when the tab on screen closes, and to New session after the last', () => {
    lists.sessions = [
      sessionEntity({ id: 'a', name: 'Fix login' }),
      sessionEntity({ id: 'b', name: 'New website' }),
    ];
    openFirst('a', 'b');
    render(<SessionTabs shown={{ kind: 'session', id: 'a' }} bot={noBot} />);

    fireEvent.click(screen.getAllByRole('button', { name: 'sessions.tabs.close' })[0]);
    expect(navigate).toHaveBeenLastCalledWith({
      to: '/sessions/$sessionId',
      params: { sessionId: 'b' },
    });

    cleanup();
    lists.sessions = [sessionEntity({ id: 'b', name: 'New website' })];
    render(<SessionTabs shown={{ kind: 'session', id: 'b' }} bot={noBot} />);
    fireEvent.click(screen.getByRole('button', { name: 'sessions.tabs.close' }));
    expect(navigate).toHaveBeenLastCalledWith({ to: '/sessions/new' });
  });

  it('leaves off a session deleted since its tab opened, and never steps onto it', () => {
    lists.sessions = [
      sessionEntity({ id: 'a', name: 'Fix login' }),
      sessionEntity({ id: 'c', name: 'Retry policy' }),
    ];
    openFirst('a', 'gone', 'c');
    render(<SessionTabs shown={{ kind: 'session', id: 'a' }} bot={noBot} />);

    expect(screen.getAllByRole('link').map((link) => link.textContent)).toEqual([
      'Fix login',
      'Retry policy',
    ]);
    fireEvent.click(screen.getAllByRole('button', { name: 'sessions.tabs.close' })[0]);
    expect(navigate).toHaveBeenLastCalledWith({
      to: '/sessions/$sessionId',
      params: { sessionId: 'c' },
    });
  });

  it('keeps the tab of the session on screen when the list leaves it out, a deleted one opened from a link', () => {
    lists.sessions = [sessionEntity({ id: 'b', name: 'New website' })];
    lists.detail = sessionEntity({ id: 'old', name: 'Deleted work' });
    openFirst('b');
    render(<SessionTabs shown={{ kind: 'session', id: 'old' }} bot={noBot} />);

    expect(screen.getByRole('link', { name: 'Deleted work' }).getAttribute('aria-current')).toBe(
      'page',
    );
  });

  // The side-bot picker and the mention menu search every bot on the API, so
  // a tab can open on a bot the walk of the bots never reached: a regression
  // dropped it as deleted.
  it('keeps the tab of a bot past a walk of the bots that stopped short, and drops it after a whole one', () => {
    lists.sessions = [sessionEntity({ id: 'a', name: 'Fix login' })];
    lists.bots = [];
    lists.botsShort = new Error('stopped at a thousand');
    accountStorage.setItem('oppenheimer.sessions.tabs', JSON.stringify(['session:a', 'bot:far']));
    const bot = (id: string) => <span>{`bot ${id}`}</span>;
    render(<SessionTabs shown={{ kind: 'session', id: 'a' }} bot={bot} />);
    expect(screen.getByText('bot far')).toBeTruthy();

    cleanup();
    lists.botsShort = null;
    render(<SessionTabs shown={{ kind: 'session', id: 'a' }} bot={bot} />);
    expect(screen.queryByText('bot far')).toBeNull();
  });

  it('closes a tab not on screen without leaving the page', () => {
    lists.sessions = [
      sessionEntity({ id: 'a', name: 'Fix login' }),
      sessionEntity({ id: 'b', name: 'New website' }),
    ];
    openFirst('a', 'b');
    render(<SessionTabs shown={{ kind: 'session', id: 'a' }} bot={noBot} />);

    fireEvent.click(screen.getAllByRole('button', { name: 'sessions.tabs.close' })[1]);
    expect(navigate).not.toHaveBeenCalled();
    expect(screen.getAllByRole('link').map((link) => link.textContent)).toEqual(['Fix login']);
  });

  it('keeps the open tabs on New session, adds none for it, and lights a New session tab', () => {
    lists.sessions = [sessionEntity({ id: 'a', name: 'Fix login' })];
    openFirst('a');
    render(<SessionTabs shown={null} bot={noBot} />);

    const links = screen.getAllByRole('link');
    expect(links.map((link) => link.textContent)).toEqual(['Fix login', 'sessions.tabs.new']);
    expect(links[1].getAttribute('aria-current')).toBe('page');
    expect(screen.queryByRole('button', { name: 'sessions.tabs.new' })).toBeNull();
    expect(accountStorage.getItem('oppenheimer.sessions.tabs')).toBe('["session:a"]');

    fireEvent.click(screen.getAllByRole('button', { name: 'sessions.tabs.close' })[0]);
    expect(navigate).not.toHaveBeenCalled();
  });

  it('keeps the New session tab open, unlit, on another tab, so the strip does not reflow, until it is closed', () => {
    lists.sessions = [sessionEntity({ id: 'a', name: 'Fix login' })];
    openFirst('a');
    render(<SessionTabs shown={null} bot={noBot} />);
    cleanup();

    render(<SessionTabs shown={{ kind: 'session', id: 'a' }} bot={noBot} />);
    const links = screen.getAllByRole('link');
    expect(links.map((link) => link.textContent)).toEqual(['Fix login', 'sessions.tabs.new']);
    expect(links[1].getAttribute('aria-current')).toBeNull();
    // The tab stands where the plus would: no plus beside it.
    expect(screen.queryByRole('button', { name: 'sessions.tabs.new' })).toBeNull();

    fireEvent.click(screen.getAllByRole('button', { name: 'sessions.tabs.close' })[1]);
    expect(navigate).not.toHaveBeenCalled();
    expect(screen.getAllByRole('link').map((link) => link.textContent)).toEqual(['Fix login']);
    expect(screen.getByRole('button', { name: 'sessions.tabs.new' })).toBeTruthy();
  });

  it('goes to the last tab when New session on screen is closed, and gives it no close when it is the only one', () => {
    lists.sessions = [sessionEntity({ id: 'a', name: 'Fix login' })];
    openFirst('a');
    render(<SessionTabs shown={null} bot={noBot} />);
    fireEvent.click(screen.getAllByRole('button', { name: 'sessions.tabs.close' })[1]);
    expect(navigate).toHaveBeenLastCalledWith({
      to: '/sessions/$sessionId',
      params: { sessionId: 'a' },
    });

    cleanup();
    window.localStorage.clear();
    render(<SessionTabs shown={null} bot={noBot} />);
    expect(screen.queryByRole('button', { name: 'sessions.tabs.close' })).toBeNull();
  });

  it('holds the place of a tab whose list is still loading, so the strip does not reflow when it lands', () => {
    lists.detail = sessionEntity({ id: 'a', name: 'Fix login' });
    lists.sessionsPending = true;
    openFirst('a', 'b', 'c');
    const { container } = render(<SessionTabs shown={{ kind: 'session', id: 'a' }} bot={noBot} />);

    // The shown tab from the session itself, and one placeholder for each of the others.
    expect(screen.getAllByRole('link').map((link) => link.textContent)).toEqual(['Fix login']);
    expect(container.querySelectorAll('[data-slot="chat-tab"]')).toHaveLength(3);
  });

  it("opens a tab's menu on a right-click, and its closes leave the strip and the screen as a browser's do", async () => {
    lists.sessions = [
      sessionEntity({ id: 'a', name: 'Fix login' }),
      sessionEntity({ id: 'b', name: 'New website' }),
      sessionEntity({ id: 'c', name: 'Retry policy' }),
    ];
    openFirst('a', 'b', 'c');
    render(<SessionTabs shown={{ kind: 'session', id: 'c' }} bot={noBot} />);
    const names = () => screen.getAllByRole('link').map((link) => link.textContent);

    // The first tab has nothing to its left.
    fireEvent.contextMenu(screen.getByRole('link', { name: 'Fix login' }));
    const left = await screen.findByRole('menuitem', { name: 'sessions.tabs.menu.closeLeft' });
    expect(left.getAttribute('aria-disabled')).toBe('true');
    fireEvent.click(screen.getByRole('menuitem', { name: 'sessions.tabs.menu.closeRight' }));
    // The page on screen closed with them: the tab whose menu it was is shown.
    expect(names()).toEqual(['Fix login', 'Retry policy']);
    expect(navigate).toHaveBeenLastCalledWith({
      to: '/sessions/$sessionId',
      params: { sessionId: 'a' },
    });
  });

  it('goes to New session when the menu closes every tab', async () => {
    lists.sessions = [
      sessionEntity({ id: 'a', name: 'Fix login' }),
      sessionEntity({ id: 'b', name: 'New website' }),
    ];
    openFirst('a', 'b');
    render(<SessionTabs shown={{ kind: 'session', id: 'a' }} bot={noBot} />);

    fireEvent.contextMenu(screen.getByRole('link', { name: 'New website' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'sessions.tabs.menu.closeAll' }));
    expect(navigate).toHaveBeenLastCalledWith({ to: '/sessions/new' });
    expect(accountStorage.getItem('oppenheimer.sessions.tabs')).toBe('[]');
  });

  it("offers a session tab the menu of the session's sidebar row, making the same writes", async () => {
    lists.sessions = [
      sessionEntity({ id: 'a', name: 'Fix login' }),
      sessionEntity({ id: 'b', name: 'New website' }),
    ];
    openFirst('a', 'b');
    render(<SessionTabs shown={{ kind: 'session', id: 'a' }} bot={noBot} />);

    // A tab that is not on screen: the menu acts on its session, not the page's.
    fireEvent.contextMenu(screen.getByRole('link', { name: 'New website' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'sessions.sidebar.mute' }));
    expect(writes.mute).toHaveBeenCalledWith({ ids: ['b'], muted: true });
    await shut();

    fireEvent.contextMenu(screen.getByRole('link', { name: 'New website' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'sessions.sidebar.pin' }));
    // The sidebar's pins, so its row moves under Pinned.
    expect(accountStorage.getItem('oppenheimer.sidebar.pins')).toBe('["b"]');
    await shut();

    fireEvent.contextMenu(screen.getByRole('link', { name: 'New website' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'sessions.sidebar.hide' }));
    expect(writes.hide).toHaveBeenCalledWith({ id: 'b', hidden: true });
    // Hiding it leaves its tab open: the tab is the reader's, the sidebar's list is not.
    expect(screen.getAllByRole('link').map((link) => link.textContent)).toEqual([
      'Fix login',
      'New website',
    ]);
  });

  /** Right-clicks the tab that is not on screen, and picks from its menu. */
  async function pickOnTab(item: string, state: { muted?: boolean; hidden?: boolean } = {}) {
    lists.sessions = [
      sessionEntity({ id: 'a', name: 'Fix login' }),
      sessionEntity({ id: 'b', name: 'New website', ...state }),
    ];
    openFirst('a', 'b');
    render(<SessionTabs shown={{ kind: 'session', id: 'a' }} bot={noBot} />);
    fireEvent.contextMenu(screen.getByRole('link', { name: 'New website' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: item }));
  }

  // The projects' walk holds none here, so the toast's name is the pick's own.
  it("moves the tab's session to the project picked, names it, and shuts the menu", async () => {
    await pickOnTab('sessions.sidebar.move');
    fireEvent.click(await screen.findByRole('button', { name: 'Console' }));

    expect(writes.move.mock.calls).toEqual([[{ id: 'b', projectId: 'Console' }]]);
    expect(notifySuccess).toHaveBeenCalledWith('sessionMoved', {
      name: 'New website',
      project: 'Console',
    });
    await shut();
  });

  it('unmutes a muted session and shows a hidden one from its tab', async () => {
    await pickOnTab('sessions.sidebar.unmute', { muted: true });
    expect(writes.mute.mock.calls).toEqual([[{ ids: ['b'], muted: false }]]);

    cleanup();
    await pickOnTab('sessions.sidebar.show', { hidden: true });
    expect(writes.hide.mock.calls).toEqual([[{ id: 'b', hidden: false }]]);
  });

  it('shows a refused write where the menu was', async () => {
    answers.refusal = new Error('refused');
    await pickOnTab('sessions.sidebar.mute');
    expect(await screen.findByRole('alert')).toBeTruthy();
  });
});
