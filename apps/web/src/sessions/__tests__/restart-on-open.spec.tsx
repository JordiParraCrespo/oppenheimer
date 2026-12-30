import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Link,
  Outlet,
  RouterProvider,
} from '@tanstack/react-router';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RunClosed } from '@/automations/screens/run-closed';
import type { PaneReading } from '../lib/chat-view';
import { SharedSessionPane } from '../screens/shared-session/shared-session-pane';
import { SessionPane } from '../session-pane/session-pane';

/**
 * Opening a stopped session brings it back: its owner navigates to it and the
 * pane restarts it, drawing only a skeleton while the host brings the terminal
 * back. Nothing short of opening it does: a row in a list, a pointer resting
 * on its link (the router preloads on intent), or a guest's view of a share.
 * A session that cannot come back (deleted, its host offline) keeps the
 * stopped pane, and a restart that fails, or that the host never answers,
 * falls back to it with Restart and the reason.
 */

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
  initReactI18next: { type: '3rdParty', init: () => {} },
}));

vi.mock('@oppenheimer/frontend-core/react', async (original) => ({
  ...(await original<typeof import('@oppenheimer/frontend-core/react')>()),
  useFeatureFlag: () => false,
  useDeploymentCapabilities: () => ({ data: undefined }),
  useErrorMessage: () => (error: unknown, fallback: string) => ({
    message: error instanceof Error && error.message ? error.message : fallback,
  }),
  shareEntities: (data: unknown) => data,
}));

vi.mock('../session-pane/hooks/use-session-attention', () => ({ useSessionAttention: () => {} }));

vi.mock('../hooks/use-session-chat', () => ({
  useSessionChat: () => ({}),
  useChatAvailable: () => false,
  useChatReading: () => ({ offered: false }),
}));

type Session = Record<string, unknown>;

let session: Session;
let hostOnline: boolean | undefined;
type RestartState = { isPending: boolean; isSuccess: boolean; error: unknown };
/** What the API does with the next restart: holds it, takes it, or refuses it. */
let restartAnswer: 'held' | 'taken' | Error;
let restartState: RestartState;
const restartListeners = new Set<() => void>();
const mutate = vi.fn(() => {
  restartState =
    restartAnswer === 'held'
      ? { isPending: true, isSuccess: false, error: null }
      : restartAnswer === 'taken'
        ? { isPending: false, isSuccess: true, error: null }
        : { isPending: false, isSuccess: false, error: restartAnswer };
  for (const listener of restartListeners) listener();
});
const sessionListeners = new Set<() => void>();

/** The session as the API now answers it, to every pane that reads it. */
function sessionBecomes(next: Session) {
  session = next;
  act(() => {
    for (const listener of sessionListeners) listener();
  });
}

vi.mock('@oppenheimer/frontend-consumer/react', async () => {
  const { useSyncExternalStore } = await import('react');
  return {
    RESTART_WATCH_MS: 60_000,
    useSuspenseSession: () => ({
      data: useSyncExternalStore(
        (listener) => {
          sessionListeners.add(listener);
          return () => sessionListeners.delete(listener);
        },
        () => session,
      ),
      error: null,
    }),
    useSessionOpening: () => ({
      opening: false,
      progress: undefined,
      read: { error: null, dataUpdatedAt: 0 },
    }),
    // A session whose agent is on its host: no install pane over the terminal.
    useSessionAgentMissing: () => ({ data: null }),
    useOpenSessionWindow: () => ({
      mutate: () => {},
      isPending: false,
      error: null,
      reset: () => {},
    }),
    useAcknowledgeSessionReport: () => ({ mutate: () => {} }),
    useRestartSession: () => ({
      mutate,
      ...useSyncExternalStore(
        (listener) => {
          restartListeners.add(listener);
          return () => restartListeners.delete(listener);
        },
        () => restartState,
      ),
    }),
    useHostPresence: ({ enabled }: { enabled: boolean }) => ({
      data: enabled ? hostOnline : undefined,
      isError: false,
    }),
    useSuspenseSharedSession: () => ({
      data: { name: 'Fix the list', state: 'stopped', expiresAt: null, access: 'read' },
      error: null,
      refetch: () => {},
    }),
  };
});

function stoppedSession(overrides: Session = {}): Session {
  return {
    id: 's-1',
    name: 'Fix the list',
    agent: 'claude-code',
    hostId: 'h-1',
    createdAt: new Date('2026-11-24T07:00:00Z'),
    lifecycle: 'open',
    stoppedAt: new Date('2026-11-24T08:00:00Z'),
    isLive: false,
    isResolved: false,
    isProvisioning: false,
    isFolder: false,
    cloud: null,
    isCloud: false,
    cloudSessionId: null,
    state: 'stopped',
    lastEventAt: null,
    cwdCheckout: { branch: 'fix-the-list' },
    launch: {},
    ...overrides,
  };
}

/** What stands for a terminal on its way back: it has no words. */
const GHOST = '[data-slot="terminal-loading"]';
const comingBack = () => waitFor(() => expect(document.querySelector(GHOST)).toBeTruthy());

/** The terminal in small: what stands before it is up, then itself. */
const terminalOf = (_: unknown, reading: PaneReading) =>
  reading.beforeUp ? <div>{reading.beforeUp}</div> : <p>terminal</p>;

/** The console in small: a list of sessions linking to each, and the session's page. */
function mountConsole(
  path: string,
  restartOnOpen = true,
  closed?: ComponentProps<typeof SessionPane>['closed'],
) {
  const root = createRootRoute({ component: () => <Outlet /> });
  const list = createRoute({
    getParentRoute: () => root,
    path: '/',
    component: () => (
      <Link to="/sessions/$sessionId" params={{ sessionId: 's-1' }}>
        Fix the list
      </Link>
    ),
  });
  const pane = createRoute({
    getParentRoute: () => root,
    path: '/sessions/$sessionId',
    component: () => (
      <SessionPane
        sessionId="s-1"
        restartOnOpen={restartOnOpen}
        terminal={terminalOf}
        closed={closed}
      />
    ),
  });
  const fresh = createRoute({ getParentRoute: () => root, path: '/sessions/new' });
  const router = createRouter({
    routeTree: root.addChildren([list, pane, fresh]),
    history: createMemoryHistory({ initialEntries: [path] }),
    defaultPreload: 'intent',
    defaultPreloadDelay: 0,
  });
  render(<RouterProvider router={router} />);
  return router;
}

beforeEach(() => {
  session = stoppedSession();
  hostOnline = true;
  restartAnswer = 'held';
  restartState = { isPending: false, isSuccess: false, error: null };
  mutate.mockClear();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('a stopped session opened by its owner', () => {
  it('restarts on open and draws a skeleton, not the stopped page, while it comes back', async () => {
    mountConsole('/sessions/s-1');
    await comingBack();
    expect(screen.queryByText('sessions.closed.descriptionNoBranch')).toBeNull();
    expect(screen.queryByText('sessions.closed.description')).toBeNull();
    expect(screen.queryByText('nav.newSession')).toBeNull();
    expect(mutate).toHaveBeenCalledTimes(1);
    expect(mutate).toHaveBeenCalledWith('s-1');
  });

  it('is not woken by its row, a pointer resting on its link or the preload that starts', async () => {
    const router = mountConsole('/');
    const link = await screen.findByText('Fix the list');
    fireEvent.mouseEnter(link);
    fireEvent.focus(link);
    await act(async () => {
      await router.preloadRoute({ to: '/sessions/$sessionId', params: { sessionId: 's-1' } });
    });
    expect(mutate).not.toHaveBeenCalled();

    fireEvent.click(link);
    await comingBack();
    expect(mutate).toHaveBeenCalledTimes(1);
  });

  it('keeps the stopped pane when its host is offline', async () => {
    hostOnline = false;
    mountConsole('/sessions/s-1');
    expect(await screen.findByText('sessions.closed.restart')).toBeTruthy();
    expect(mutate).not.toHaveBeenCalled();
  });

  it('waits for the button on one stopped before it ever started', async () => {
    // Its restart is its first launch: opening it would run the task that was called off.
    session = stoppedSession({ lifecycle: 'starting' });
    mountConsole('/sessions/s-1');
    fireEvent.click(await screen.findByText('sessions.closed.restart'));
    expect(mutate).toHaveBeenCalledTimes(1);
    // The press takes the stopped page away: there is nothing left to press twice.
    expect(screen.queryByRole('button')).toBeNull();
    await comingBack();
  });

  it('still waits for the button when its host’s late word that it started arrives', async () => {
    session = stoppedSession({ lifecycle: 'starting' });
    mountConsole('/sessions/s-1');
    await screen.findByText('sessions.closed.restart');
    sessionBecomes(stoppedSession({ lifecycle: 'open' }));
    expect(await screen.findByText('sessions.closed.restart')).toBeTruthy();
    expect(mutate).not.toHaveBeenCalled();
  });

  it('does not restart a deleted session', async () => {
    session = stoppedSession({ lifecycle: 'resolved', isResolved: true });
    mountConsole('/sessions/s-1');
    expect(await screen.findByText('sessions.closed.deleted')).toBeTruthy();
    expect(screen.queryByText('sessions.closed.restart')).toBeNull();
    expect(mutate).not.toHaveBeenCalled();
  });

  it('falls back to the stopped pane, with Restart and the reason, when the restart fails', async () => {
    restartAnswer = new Error('host refused');
    mountConsole('/sessions/s-1');
    expect(await screen.findByText('host refused')).toBeTruthy();
    expect(screen.getByText('sessions.closed.restart')).toBeTruthy();
  });

  it('falls back to the stopped pane when the host never brings the terminal back', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    restartAnswer = 'taken';
    mountConsole('/sessions/s-1');
    await comingBack();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(60_000);
    });
    expect(screen.getByText('sessions.closed.restartFailed')).toBeTruthy();
    expect(screen.getByText('sessions.closed.restart')).toBeTruthy();
  });
});

describe('a session that stops while its pane is open', () => {
  it('stays stopped when it was running as it opened', async () => {
    session = stoppedSession({ isLive: true, stoppedAt: null, state: 'idle' });
    mountConsole('/sessions/s-1');
    expect(await screen.findByText('terminal')).toBeTruthy();
    sessionBecomes(stoppedSession());
    expect(await screen.findByText('sessions.closed.restart')).toBeTruthy();
    expect(mutate).not.toHaveBeenCalled();
  });

  it('reads stopped, not Restarting, when stopped again after it came back', async () => {
    restartAnswer = 'taken';
    mountConsole('/sessions/s-1');
    await comingBack();
    sessionBecomes(stoppedSession({ isLive: true, stoppedAt: null, state: 'idle' }));
    await screen.findByText('terminal');
    sessionBecomes(stoppedSession({ stoppedAt: new Date('2026-11-24T12:00:00Z') }));
    expect(await screen.findByText('sessions.closed.restart')).toBeTruthy();
    expect(document.querySelector(GHOST)).toBeNull();
    expect(mutate).toHaveBeenCalledTimes(1);
  });
});

describe('a stopped session in the side pane', () => {
  it('is not restarted by a layout that reopens it beside another', async () => {
    mountConsole('/sessions/s-1', false);
    expect(await screen.findByText('sessions.closed.restart')).toBeTruthy();
    expect(mutate).not.toHaveBeenCalled();
  });
});

describe('a stopped session its caller draws its own way, as a run', () => {
  it('comes back from the caller’s own button, and says why when it cannot', async () => {
    mountConsole('/sessions/s-1', false, ({ restart }) => (
      <RunClosed branch={null} onOpen={restart} backToAutomation={<a href="/">back</a>} />
    ));
    const open = await screen.findByText('automations.runClosed.open');
    expect(mutate).not.toHaveBeenCalled();
    restartAnswer = 'taken';
    vi.useFakeTimers({ shouldAdvanceTime: true });
    fireEvent.click(open);
    expect(mutate).toHaveBeenCalledWith('s-1');
    expect(screen.queryByText('automations.runClosed.open')).toBeNull();
    await comingBack();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(60_000);
    });
    expect(screen.getByText('sessions.closed.restartFailed')).toBeTruthy();
    expect(screen.getByText('automations.runClosed.open')).toBeTruthy();
  });
});

describe('a stopped session a guest opens from a share', () => {
  it('keeps the guest’s stopped page and restarts nothing', () => {
    render(<SharedSessionPane slug="abc" />);
    expect(screen.getByText('sessions.shared.stopped.title')).toBeTruthy();
    expect(mutate).not.toHaveBeenCalled();
  });
});
