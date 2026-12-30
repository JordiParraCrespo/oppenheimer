import { sessionEntity } from '@oppenheimer/frontend-consumer/testing';
import { unsavedInput } from '@oppenheimer/frontend-core';
import { act, cleanup, fireEvent, render, renderHook, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ResizeObserverStub } from '@/__tests__/support/resize-observer';
import { sessionChatFor } from '../lib/session-chats';
import { SharedSessionPane } from '../screens/shared-session/shared-session-pane';
import { useTerminalWait } from '../session-chat/session-chat-send/hooks/use-terminal-wait';
import { SessionCloudChat } from '../session-pane/session-cloud-chat/session-cloud-chat';
import { SessionPane } from '../session-pane/session-pane';
import { SessionTerminal } from '../session-terminal/session-terminal';

/**
 * The view a live session opens on: its chat, as soon as the host sends one;
 * a share, the terminal. The regressions: a pane that opens on the terminal
 * with the chat a press away, one that draws an empty chat for an agent that
 * has none, a reader who picked Terminal sent back to the chat by the next
 * line, the terminal flashing before the chat, and an agent waiting on a dialog the chat hides, with a composer that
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
vi.mock('../session-pane/session-stopped', () => ({ SessionStopped: () => null }));
vi.mock('../session-pane/session-provisioning/session-provisioning', () => ({
  SessionProvisioning: () => null,
}));
vi.mock('../session-terminal/hooks/use-session-refresh', () => ({
  useSessionRefresh: () => () => {},
}));

// xterm needs a canvas; the grid's own specs hold what it draws.
vi.mock('../session-terminal/hooks/use-terminal', () => ({
  useTerminal: () => ({
    containerRef: () => {},
    status: link,
    hasOutput: true,
    ended: null,
    awaySince: null,
    history: null,
    retryNow: () => {},
  }),
}));

const pasteFile = vi.hoisted(() => vi.fn());
let agent: 'claude-code' | 'pi';
let link: 'live' | 'connecting';
let opening: boolean;
let stopped: boolean;
/** What the start log says to a pane that asks. */
let startingStill: boolean;
let waiting: { state: 'waiting-on-you'; observedSince: Date } | null;
vi.mock('@oppenheimer/frontend-consumer/react', async (original) => ({
  ...(await original<typeof import('@oppenheimer/frontend-consumer/react')>()),
  RESTART_WATCH_MS: 60_000,
  useSuspenseSession: (id: string) => ({
    data: sessionEntity({
      id,
      agent,
      state: 'idle',
      hostId: null,
      ...waiting,
      ...(stopped ? { stoppedAt: new Date() } : {}),
    }),
    error: null,
  }),
  useSessionOpening: (_: unknown, { ask }: { ask: boolean }) => opening || (ask && startingStill),
  useAcknowledgeSessionReport: () => ({ mutate: () => {} }),
  useRestartSession: () => ({ mutate: () => {}, isPending: false, isSuccess: false, error: null }),
  useHostPresence: () => ({ data: true, isError: false }),
  useSessionStream: () => () => {},
  useSharedSessionStream: () => () => {},
  useCloudChatFeed: () => async () => ({ start: () => () => {} }),
  usePasteSessionFile: () => ({ mutateAsync: pasteFile }),
  useVoiceDictation: () => ({ available: false, transcribe: vi.fn() }),
  useSuspenseSharedSession: () => ({
    data: { name: 'Fix the list', state: 'live', expiresAt: null, access: 'read' },
    error: null,
    refetch: () => {},
  }),
}));

const PROMPT = 'Fix the flaky test';
const LOADING = 'sessions.chat.loading.title';

/** Drawn and not hidden: the chat stays in the page while the terminal shows. */
const onScreen = (text: string) =>
  screen.queryAllByText(text).some((element) => !element.closest('[style*="display: none"]'));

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
  agent = 'claude-code';
  waiting = null;
  link = 'live';
  opening = false;
  stopped = false;
  startingStill = false;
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

  // What breaks this: the terminal drawn first and swapped for the chat a
  // moment later, with the view switch pushed into the bar as it comes.
  it('holds the chat’s place, and the switch’s, until the host sends it', () => {
    openSession('s-coming');
    expect(onScreen(LOADING)).toBe(true);
    const chat = switchTo('chat');
    const terminal = switchTo('terminal');
    if (!chat || !terminal) throw new Error('no view switch');
    // Chat stands first.
    expect(chat.compareDocumentPosition(terminal)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    act(() => hostSendsChat('s-coming'));
    expect(onScreen(LOADING)).toBe(false);
    expect(onScreen(PROMPT)).toBe(true);
  });

  it('gives the pane to the terminal when a host never sends the chat', () => {
    vi.useFakeTimers();
    openSession('s-old-runner');
    act(() => vi.advanceTimersByTime(5_000));
    expect(onScreen(LOADING)).toBe(false);
    expect(switchTo('chat')).toBeNull();
    vi.useRealTimers();
  });

  // What breaks this: a clock that starts before there is a terminal to bring
  // the chat, so a slow host or a slow start flips the pane twice.
  it.each(['a host slow to answer', 'an agent slow to start'])(
    'holds the chat’s place for %s',
    (slow) => {
      vi.useFakeTimers();
      const key = `s-${slow}`;
      if (slow.startsWith('a host')) link = 'connecting';
      else opening = true;
      const { rerender } = openSession(key);
      act(() => vi.advanceTimersByTime(60_000));
      link = 'live';
      opening = false;
      rerender(sessionPane(key));
      expect(onScreen(LOADING)).toBe(true);
      act(() => hostSendsChat(key));
      expect(onScreen(PROMPT)).toBe(true);
      vi.useRealTimers();
    },
  );

  // A host sends no chat to a terminal attached before the session is made.
  it('waits for the start of a session opened in the middle of it, then shows its chat', () => {
    vi.useFakeTimers();
    startingStill = true;
    const { rerender } = openSession('s-mid-start');
    act(() => vi.advanceTimersByTime(500));
    act(() => vi.advanceTimersByTime(60_000));
    expect(switchTo('chat')).toBeNull();
    startingStill = false;
    rerender(sessionPane('s-mid-start'));
    expect(onScreen(LOADING)).toBe(true);
    act(() => hostSendsChat('s-mid-start'));
    expect(onScreen(PROMPT)).toBe(true);
    vi.useRealTimers();
  });

  it('keeps what was typed before the chat came, says it was not sent, and brings it back with a late chat', () => {
    vi.useFakeTimers();
    openSession('s-early');
    const field = screen.getByRole('textbox');
    fireEvent.change(field, { target: { value: 'typed early' } });
    act(() => void fireEvent.keyDown(field, { key: 'Enter' }));
    expect(onScreen('sessions.chat.loading.sendLater')).toBe(true);
    act(() => vi.advanceTimersByTime(5_000));
    expect(onScreen(LOADING)).toBe(false);
    act(() => hostSendsChat('s-early'));
    expect((screen.getByRole('textbox') as HTMLTextAreaElement).value).toBe('typed early');
    // The turns came while the chat was hidden: they are drawn, not "nothing said yet".
    expect(onScreen(PROMPT)).toBe(true);
    vi.useRealTimers();
  });

  it('is the terminal for an agent with no chat, with no view to switch to', () => {
    agent = 'pi';
    openSession('s-no-chat');
    expect(onScreen(LOADING)).toBe(false);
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
    expect(onScreen(PROMPT)).toBe(false);
    act(() =>
      sessionChatFor('s-picked').apply({
        entries: [
          JSON.stringify({ type: 'user', uuid: 'u2', message: { role: 'user', content: 'More' } }),
        ],
      }),
    );
    expect(onScreen(PROMPT)).toBe(false);
  });

  it('is the terminal for a guest on a share', () => {
    render(<SharedSessionPane slug="abc" />);
    act(() => hostSendsChat('share:abc'));
    expect(onScreen(PROMPT)).toBe(false);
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
    expect(onScreen(PROMPT)).toBe(false);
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

  // What breaks this: a message whose upload fails while the terminal shows
  // is gone when the reader comes back.
  it('gives back a message, with the reason, whose file failed to arrive meanwhile', async () => {
    vi.useRealTimers();
    let refuse: (error: Error) => void = () => {};
    pasteFile.mockReturnValue(
      new Promise<void>((_, reject) => {
        refuse = reject;
      }),
    );
    hostSendsChat('s-upload');
    openSession('s-upload');
    fireEvent.change(document.querySelector('input[type="file"]') as HTMLElement, {
      target: { files: [new File(['x'], 'notes.pdf', { type: 'application/pdf' })] },
    });
    fireEvent.change(composer() as HTMLElement, { target: { value: 'Look at this' } });
    fireEvent.keyDown(composer() as HTMLElement, { key: 'Enter' });
    fireEvent.click(switchTo('terminal') as HTMLElement);
    await act(async () => refuse(new Error('The host is offline')));
    fireEvent.click(switchTo('chat') as HTMLElement);
    expect((composer() as HTMLTextAreaElement).value).toBe('Look at this');
    expect(screen.getByText('notes.pdf')).toBeTruthy();
    expect(screen.getByRole('alert').textContent).toContain('sessions.session.file.failedTitle');
  });

  // What breaks this: the composer leaves with a stopped session's chat.
  it('keeps a half-written message and its files while the session is stopped', () => {
    hostSendsChat('s-stop');
    const { rerender } = openSession('s-stop');
    fireEvent.change(composer() as HTMLElement, { target: { value: 'Then rename it' } });
    fireEvent.change(document.querySelector('input[type="file"]') as HTMLElement, {
      target: { files: [new File(['x'], 'notes.pdf', { type: 'application/pdf' })] },
    });
    stopped = true;
    rerender(sessionPane('s-stop'));
    expect(composer()).toBeNull();
    stopped = false;
    rerender(sessionPane('s-stop'));
    expect((composer() as HTMLTextAreaElement).value).toBe('Then rename it');
    expect(screen.getByText('notes.pdf')).toBeTruthy();
  });

  // What breaks this: words dropped because their files landed after the chat
  // had gone, with no terminal to type them into; or the files landing twice.
  it('keeps the words, and not the file, of a message whose session stopped as it uploaded', async () => {
    vi.useRealTimers();
    let land: () => void = () => {};
    pasteFile.mockReturnValue(
      new Promise<void>((resolve) => {
        land = resolve;
      }),
    );
    hostSendsChat('s-sent');
    const { rerender } = openSession('s-sent');
    fireEvent.change(document.querySelector('input[type="file"]') as HTMLElement, {
      target: { files: [new File(['x'], 'notes.pdf', { type: 'application/pdf' })] },
    });
    fireEvent.change(composer() as HTMLElement, { target: { value: 'Look at this' } });
    fireEvent.keyDown(composer() as HTMLElement, { key: 'Enter' });
    stopped = true;
    rerender(sessionPane('s-sent'));
    land();
    // The host is given a moment to paste the path (FILES_SETTLE_MS).
    await act(() => new Promise((settled) => setTimeout(settled, 1_800)));
    stopped = false;
    rerender(sessionPane('s-sent'));
    expect((composer() as HTMLTextAreaElement).value).toBe('Look at this');
    expect(screen.queryByText('notes.pdf')).toBeNull();
  });

  // What breaks this: a switch of account that drops attached files unasked.
  it('counts attached files as unsaved, and words alone not', () => {
    hostSendsChat('s-files');
    openSession('s-files');
    fireEvent.change(composer() as HTMLElement, { target: { value: 'Look at this' } });
    expect(unsavedInput.any()).toBe(false);
    fireEvent.change(document.querySelector('input[type="file"]') as HTMLElement, {
      target: { files: [new File(['x'], 'notes.pdf', { type: 'application/pdf' })] },
    });
    expect(unsavedInput.any()).toBe(true);
  });

  // What breaks this: a message waiting for the agent, whose field is already
  // empty, dropped with the pane.
  it('gives back a message that still waited for the agent when the session was left', async () => {
    hostSendsChat('s-queued');
    const pane = openSession('s-queued');
    fireEvent.change(composer() as HTMLElement, { target: { value: 'Then rename it' } });
    fireEvent.keyDown(composer() as HTMLElement, { key: 'Enter' });
    await act(async () => {});
    expect((composer() as HTMLTextAreaElement).value).toBe('');
    expect(screen.getByText('Then rename it')).toBeTruthy();
    pane.unmount();
    openSession('s-queued');
    expect((composer() as HTMLTextAreaElement).value).toBe('Then rename it');
  });

  // What breaks this: a cloud session's chat opened without whose it is.
  it('keeps a half-written message of a cloud session', () => {
    hostSendsChat('cloud:s-cloud');
    const chat = <SessionCloudChat session={sessionEntity({ id: 's-cloud' })} />;
    const first = render(chat);
    fireEvent.change(composer() as HTMLElement, { target: { value: 'Then rename it' } });
    first.unmount();
    render(chat);
    expect((composer() as HTMLTextAreaElement).value).toBe('Then rename it');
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
