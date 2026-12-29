import { sessionEntity } from '@oppenheimer/frontend-consumer/testing';
import { act, cleanup, fireEvent, render, renderHook, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ResizeObserverStub } from '@/__tests__/support/resize-observer';
import { createKnownWaits } from '../lib/known-waits';
import { sessionChatFor } from '../lib/session-chats';
import { SharedSessionPane } from '../screens/shared-session/shared-session-pane';
import { useTerminalWait } from '../session-chat/session-chat-send/hooks/use-terminal-wait';
import { SessionPane } from '../session-pane/session-pane';
import { SessionTerminal } from '../session-terminal/session-terminal';

/**
 * The view a live session opens on: its chat, as soon as the host sends one;
 * a share, the terminal. The regressions: a pane that opens on the terminal
 * with the chat a press away, one that draws an empty chat for an agent that
 * has none, a reader who picked Terminal sent back to the chat by the next
 * line, and an agent waiting on a dialog the chat hides, with a composer that
 * would type into it.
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

let waiting: { state: 'waiting-on-you'; observedSince: Date } | null;
vi.mock('@oppenheimer/frontend-consumer/react', async (original) => ({
  ...(await original<typeof import('@oppenheimer/frontend-consumer/react')>()),
  RESTART_WATCH_MS: 60_000,
  useSuspenseSession: (id: string) => ({
    data: sessionEntity({ id, state: 'idle', hostId: null, ...waiting }),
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

function sessionPane(sessionId: string) {
  return (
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
    />
  );
}

const openSession = (sessionId: string) => render(sessionPane(sessionId));

const switchTo = (view: 'terminal' | 'chat') =>
  screen.queryByText(`sessions.chat.view.${view}`) ??
  screen.queryByRole('button', { name: `sessions.chat.view.${view}` });

beforeEach(() => {
  waiting = null;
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

  it('is the terminal for a guest on a share', () => {
    render(<SharedSessionPane slug="abc" />);
    act(() => hostSendsChat('share:abc'));
    expect(screen.queryByText(PROMPT)).toBeNull();
  });
});

describe('the chat of a session whose agent waits on the reader', () => {
  const WAIT = 'sessions.chat.terminalWait.title';
  const composer = () => screen.queryByRole('textbox');
  const since = new Date('2026-12-29T09:00:00Z');
  /** How long a dialog may take to be read off the terminal, then how long the host may take to hear. */
  const screenIsRead = () => act(() => vi.advanceTimersByTime(3_000));
  const hostHears = () => act(() => vi.advanceTimersByTime(15_000));

  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('says so in place of the composer, and leads to the terminal, when the chat has no card for it', () => {
    waiting = { state: 'waiting-on-you', observedSince: since };
    hostSendsChat('s-plan');
    openSession('s-plan');
    screenIsRead();
    expect(screen.getByText(WAIT)).toBeTruthy();
    expect(composer()).toBeNull();
    fireEvent.click(screen.getByText('sessions.chat.terminalWait.open'));
    expect(screen.queryByText(PROMPT)).toBeNull();
  });

  it('leaves a question to its own card, and says nothing more once that is answered', () => {
    waiting = { state: 'waiting-on-you', observedSince: since };
    hostSendsChat('s-question');
    const line = (type: 'user' | 'assistant', content: unknown[]) =>
      act(() =>
        sessionChatFor('s-question').apply({
          entries: [JSON.stringify({ type, uuid: type, message: { role: type, content } })],
        }),
      );
    line('assistant', [
      {
        type: 'tool_use',
        id: 'q1',
        name: 'AskUserQuestion',
        input: {
          questions: [
            {
              question: 'Which screen?',
              header: 'Scope',
              multiSelect: false,
              options: [{ label: 'Wallet' }, { label: 'Swap' }],
            },
          ],
        },
      },
    ]);
    openSession('s-question');
    expect(screen.getAllByText('Which screen?').length).toBeGreaterThan(0);
    expect(screen.queryByText(WAIT)).toBeNull();

    // The transcript has the answer before the host says the wait is over.
    line('user', [{ type: 'tool_result', tool_use_id: 'q1', content: 'Wallet' }]);
    expect(screen.queryByText(WAIT)).toBeNull();
    expect(composer()).toBeTruthy();
  });

  // What breaks this: opening a session stopped on an ordinary permission
  // flashes the terminal's card, whose rows then turn into Allow and Deny.
  it('says nothing of a permission whose dialog is still being read off the terminal', () => {
    const { result, rerender } = renderHook(({ carded }) => useTerminalWait(since, carded), {
      initialProps: { carded: false },
    });
    act(() => vi.advanceTimersByTime(1_000));
    expect(result.current.told).toBe(false);
    rerender({ carded: true });
    hostHears();
    expect(result.current.told).toBe(false);
  });

  it('tells of the next dialog of one wait, once the host had time to hear of the answered one', () => {
    const { result, rerender } = renderHook(({ carded }) => useTerminalWait(since, carded), {
      initialProps: { carded: true },
    });
    rerender({ carded: false });
    screenIsRead();
    expect(result.current.told).toBe(false);
    hostHears();
    expect(result.current.told).toBe(true);
  });

  it('still knows the answered wait after a visit to the terminal', () => {
    const known = createKnownWaits();
    const first = renderHook(() => useTerminalWait(since, true, known));
    first.unmount();
    const back = renderHook(() => useTerminalWait(since, false, known));
    screenIsRead();
    expect(back.result.current.told).toBe(false);
    hostHears();
    expect(back.result.current.told).toBe(true);
  });

  it('gives the composer back to a reader who sees that nothing waits, and tells of the next wait', () => {
    waiting = { state: 'waiting-on-you', observedSince: since };
    hostSendsChat('s-false');
    const pane = openSession('s-false');
    screenIsRead();
    fireEvent.click(screen.getByText('sessions.chat.terminalWait.dismiss'));
    expect(composer()).toBeTruthy();
    fireEvent.click(switchTo('terminal') as HTMLElement);
    fireEvent.click(switchTo('chat') as HTMLElement);
    screenIsRead();
    expect(composer()).toBeTruthy();
    waiting = { state: 'waiting-on-you', observedSince: new Date('2026-12-29T09:05:00Z') };
    pane.rerender(sessionPane('s-false'));
    screenIsRead();
    expect(screen.getByText(WAIT)).toBeTruthy();
  });

  it('keeps a half-written message through a visit to the terminal', () => {
    hostSendsChat('s-draft');
    openSession('s-draft');
    fireEvent.change(composer() as HTMLElement, { target: { value: 'Then rename it' } });
    fireEvent.click(switchTo('terminal') as HTMLElement);
    expect(composer()).toBeNull();
    fireEvent.click(switchTo('chat') as HTMLElement);
    expect((composer() as HTMLTextAreaElement).value).toBe('Then rename it');
  });

  it('keeps the composer while the agent waits on nothing', () => {
    hostSendsChat('s-calm');
    openSession('s-calm');
    expect(screen.queryByText(WAIT)).toBeNull();
    expect(composer()).toBeTruthy();
  });
});
