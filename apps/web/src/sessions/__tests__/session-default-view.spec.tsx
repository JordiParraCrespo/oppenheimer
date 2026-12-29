import { sessionEntity } from '@oppenheimer/frontend-consumer/testing';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ResizeObserverStub } from '@/__tests__/support/resize-observer';
import { sessionChatFor } from '../lib/session-chats';
import { SharedSessionPane } from '../screens/shared-session/shared-session-pane';
import { SessionPane } from '../session-pane/session-pane';
import { SessionTerminal } from '../session-terminal/session-terminal';

/**
 * The view a live session opens on: its chat, for its owner and for a guest,
 * as soon as the host sends one. The regressions: a pane that opens on the
 * terminal with the chat a press away, one that draws an empty chat for an
 * agent that has none, and a reader who picked Terminal sent back to the chat
 * by the next line.
 */

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string) => key,
    i18n: { language: 'en', resolvedLanguage: 'en' },
  }),
  initReactI18next: { type: '3rdParty', init: () => {} },
}));

vi.mock('@oppenheimer/frontend-core/react', async (original) => ({
  ...(await original<typeof import('@oppenheimer/frontend-core/react')>()),
  useFeatureFlag: () => true,
  useDeploymentCapabilities: () => ({ data: undefined }),
}));

vi.mock('../session-pane/hooks/use-session-attention', () => ({ useSessionAttention: () => {} }));

vi.mock('../session-pane/session-share-button', () => ({ SessionShareButton: () => null }));
vi.mock('../session-terminal/hooks/use-session-refresh', () => ({
  useSessionRefresh: () => () => {},
}));

// xterm needs a canvas; the grid's own specs hold what it draws.
vi.mock('../session-terminal/hooks/use-terminal', () => ({
  useTerminal: () => ({
    containerRef: () => {},
    status: 'live',
    hasOutput: true,
    ended: null,
    awaySince: null,
    history: null,
    retryNow: () => {},
  }),
}));

vi.mock('@oppenheimer/frontend-consumer/react', () => ({
  RESTART_WATCH_MS: 60_000,
  useSuspenseSession: (id: string) => ({
    data: sessionEntity({ id, state: 'idle', hostId: null }),
    error: null,
  }),
  useSessionOpening: () => false,
  useAcknowledgeSessionReport: () => ({ mutate: () => {} }),
  useRestartSession: () => ({ mutate: () => {}, isPending: false, isSuccess: false, error: null }),
  useHostPresence: () => ({ data: true, isError: false }),
  useSessionStream: () => () => {},
  useSharedSessionStream: () => () => {},
  usePasteSessionFile: () => ({ mutateAsync: vi.fn() }),
  useVoiceDictation: () => ({ available: false, transcribe: vi.fn() }),
  useSuspenseSharedSession: () => ({
    data: { name: 'Fix the list', state: 'live', expiresAt: null, access: 'read' },
    error: null,
    refetch: () => {},
  }),
}));

const PROMPT = 'Fix the flaky test';

/** The host's first word on the session under `key`: its conversation so far. */
function hostSendsChat(key: string) {
  sessionChatFor(key).apply({
    reset: true,
    history: 'end',
    entries: [
      JSON.stringify({ type: 'user', uuid: 'u', message: { role: 'user', content: PROMPT } }),
    ],
  });
}

function openSession(sessionId: string) {
  return render(
    <SessionPane
      sessionId={sessionId}
      terminal={(session, reading, status) => (
        <SessionTerminal
          sessionId={session.id}
          agent={session.agent}
          hostId=""
          reading={reading}
          statusItems={status}
        />
      )}
    />,
  );
}

const switchTo = (view: 'terminal' | 'chat') =>
  screen.queryByText(`sessions.chat.view.${view}`) ??
  screen.queryByRole('button', { name: `sessions.chat.view.${view}` });

beforeEach(() => {
  vi.stubGlobal('ResizeObserver', ResizeObserverStub);
  Element.prototype.scrollTo ??= () => {};
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('the view a session opens on', () => {
  it('is the chat, once the host sends it', () => {
    openSession('s-first');
    act(() => hostSendsChat('s-first'));
    expect(screen.getAllByText(PROMPT).length).toBeGreaterThan(0);
  });

  it('is the terminal for an agent with no chat, with no view to switch to', () => {
    openSession('s-no-chat');
    expect(screen.queryByText('sessions.chat.empty.title')).toBeNull();
    expect(switchTo('chat')).toBeNull();
  });

  it('is the chat this tab kept, at once, for a session read before', () => {
    hostSendsChat('s-kept');
    openSession('s-kept');
    expect(screen.getAllByText(PROMPT).length).toBeGreaterThan(0);
  });

  it('stays on Terminal once the reader picks it, as more of the chat arrives', () => {
    hostSendsChat('s-picked');
    openSession('s-picked');
    const terminal = switchTo('terminal');
    if (!terminal) throw new Error('no view switch');
    fireEvent.click(terminal);
    expect(screen.queryByText(PROMPT)).toBeNull();
    act(() =>
      sessionChatFor('s-picked').apply({
        entries: [
          JSON.stringify({ type: 'user', uuid: 'u2', message: { role: 'user', content: 'More' } }),
        ],
      }),
    );
    expect(screen.queryByText(PROMPT)).toBeNull();
  });

  it('is the chat for a guest on a share', () => {
    render(<SharedSessionPane slug="abc" />);
    act(() => hostSendsChat('share:abc'));
    expect(screen.getAllByText(PROMPT).length).toBeGreaterThan(0);
  });
});
