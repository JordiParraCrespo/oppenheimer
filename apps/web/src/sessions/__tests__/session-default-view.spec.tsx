import type { SessionFirstTask, SessionStartProgress } from '@oppenheimer/frontend-consumer';
import { sessionEntity } from '@oppenheimer/frontend-consumer/testing';
import { unsavedInput } from '@oppenheimer/frontend-core';
import { act, cleanup, fireEvent, render, renderHook, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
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
 * would type into it. A session just started is drawn in that same chat from
 * its first frame, with what it was started on, so nothing is swapped on the way.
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

// The bar draws into the shell's slot, which is not here: its view switch is all this file reads.
vi.mock('../session-pane/session-bar', () => ({
  SessionBar: ({ tabs }: { tabs: ReactNode }) => tabs,
}));
vi.mock('../session-pane/session-share-button', () => ({ SessionShareButton: () => null }));
vi.mock('../session-pane/session-stopped', () => ({
  SessionStopped: () => <p>{STOPPED}</p>,
}));
vi.mock('../session-pane/session-provisioning/session-provisioning', () => ({
  SessionProvisioning: () => <p>{STEPS}</p>,
}));
vi.mock('../session-pane/session-agent-missing', () => ({
  SessionAgentMissing: () => <p>{INSTALL}</p>,
}));
vi.mock('../session-terminal/hooks/use-session-refresh', () => ({
  useSessionRefresh: () => () => {},
}));

// xterm needs a canvas; the grid's own specs hold what it draws.
vi.mock('../session-terminal/hooks/use-terminal', () => ({
  useTerminal: (
    _: unknown,
    { chat, held: isHeld }: { chat?: { stop?: string }; held?: boolean },
  ) => {
    stopKey = chat?.stop;
    held = isHeld;
    return {
      containerRef: () => {},
      status: link,
      hasOutput: true,
      hostWrote,
      ended: null,
      awaySince: null,
      history: null,
      retryNow: () => {},
    };
  },
}));

const STEPS = 'the steps of the start';
/** The key the pane says stops its agent. */
let stopKey: string | undefined;
const STOPPED = 'the stopped page';
const INSTALL = 'the agent is not on the host';
const pasteFile = vi.hoisted(() => vi.fn());
let agent: 'claude-code' | 'grok' | 'pi';
let link: 'live' | 'connecting';
let opening: boolean;
/** What the session was started on, as its log says; null for no task. */
let task: SessionFirstTask | null;
let stopped: boolean;
let restarting: boolean;
/** The API took the restart. */
let restarted: boolean;
/** The host has printed on the terminal; a kept picture stands there without it. */
let hostWrote: boolean;
/** Whether the terminal was last told to attach to nothing. */
let held: boolean | undefined;
let restartError: Error | null;
/** What the start log says to a pane that asks. */
let startingStill: boolean;
/** What the session's row says beyond the fixture's: where it runs, how old it is, that it failed. */
let row: Parameters<typeof sessionEntity>[0];
/** The host downloads the repository for the first time. */
let downloading: boolean;
/** The start log answered this pane, or kept failing. */
let log: 'answered' | 'unanswered' | 'failing';
/** When Try again was pressed; null for a first attempt. */
let retriedAt: Date | null;
/** The last read of the session's row failed. */
let rowError: Error | null;
let waiting: { state: 'waiting-on-you'; observedSince: Date } | null;
/** The start as its log tells it: the agent coming up until it is over. */
const progressOf = (settled: boolean): SessionStartProgress => ({
  task,
  steps: [{ id: 'agent', state: settled ? 'done' : 'running', durationMs: null, download: false }],
  retriedAt,
  downloading,
  failure: null,
  settled,
});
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
      ...row,
      ...(stopped ? { stoppedAt: new Date() } : {}),
    }),
    error: rowError,
  }),
  useSessionOpening: (_: unknown, { ask }: { ask: boolean }) => {
    const starting = opening || (ask && startingStill);
    return {
      opening: starting,
      progress: log === 'answered' ? progressOf(!starting) : undefined,
      read: { error: log === 'failing' ? new Error('no answer') : null, dataUpdatedAt: 0 },
    };
  },
  useHosts: () => ({ data: undefined }),
  useAcknowledgeSessionReport: () => ({ mutate: () => {} }),
  useRestartSession: () => ({
    mutate: () => {},
    isPending: restarting,
    isSuccess: restarted,
    error: restartError,
  }),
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
/** The ghosts, by their slot: they have no words. */
const LOADING = 'chat-loading';
const TERMINAL_LOADING = 'terminal-loading';
const NOTHING_SAID = 'sessions.chat.empty.title';
const AGENT_COMING = 'sessions.provisioning.steps.agent.coming';

/** Drawn and not hidden: the chat stays in the page while the terminal shows. */
const onScreen = (what: string) =>
  [...screen.queryAllByText(what), ...document.querySelectorAll(`[data-slot="${what}"]`)].some(
    (element) => !element.closest('[style*="display: none"]'),
  );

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

function sessionPane(sessionId: string, bar?: { open?: ReactNode }) {
  return (
    <SessionPane
      sessionId={sessionId}
      bar={bar}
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
  task = null;
  stopped = false;
  restarting = false;
  restarted = false;
  hostWrote = true;
  restartError = null;
  startingStill = false;
  row = {};
  downloading = false;
  log = 'answered';
  rowError = null;
  retriedAt = null;
  vi.stubGlobal('ResizeObserver', ResizeObserverStub);
  Element.prototype.scrollTo ??= () => {};
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

// What breaks this: Grok's Stop pressed as Escape, which its prompt ignores.
it('lends the chat the key that stops the session’s agent', () => {
  agent = 'grok';
  openSession('s-stop-key');
  expect(stopKey).toBe('\u0003');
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
  it('holds the chat’s place for a host slow to answer', () => {
    vi.useFakeTimers();
    link = 'connecting';
    const { rerender } = openSession('s-slow-host');
    act(() => vi.advanceTimersByTime(60_000));
    link = 'live';
    rerender(sessionPane('s-slow-host'));
    expect(onScreen(LOADING)).toBe(true);
    act(() => hostSendsChat('s-slow-host'));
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

  // What breaks this: a switch in the bar that changes nothing, since the tab
  // keeps the chat of a session that stopped.
  it('offers no view to switch to in the bar of a session that stopped', () => {
    hostSendsChat('s-over');
    const pane = render(sessionPane('s-over', {}));
    expect(switchTo('terminal')).toBeTruthy();
    stopped = true;
    pane.rerender(sessionPane('s-over', {}));
    expect(switchTo('terminal')).toBeNull();
  });

  it('is the terminal for a guest on a share', () => {
    render(<SharedSessionPane slug="abc" />);
    act(() => hostSendsChat('share:abc'));
    expect(onScreen(PROMPT)).toBe(false);
  });
});

/**
 * The regression: the stopped page with a busy button, then "Loading
 * conversation" with an icon and a sentence, then the conversation.
 */
describe('a stopped session asked back', () => {
  beforeEach(() => {
    stopped = true;
  });

  it('is one skeleton, over the same composer, from Restart to its conversation', () => {
    const pane = openSession('s-back');
    expect(onScreen(STOPPED)).toBe(true);

    restarting = true;
    pane.rerender(sessionPane('s-back'));
    expect(onScreen(STOPPED)).toBe(false);
    const skeleton = document.querySelector(`[data-slot="${LOADING}"]`);
    expect(skeleton?.querySelectorAll('[data-slot="skeleton"]').length).toBeGreaterThan(0);
    expect(skeleton?.textContent).toBe('common.loading');
    const field = screen.getByRole('textbox');
    fireEvent.change(field, { target: { value: 'typed early' } });

    // The terminal is back, and the host has not sent the chat.
    stopped = false;
    restarting = false;
    pane.rerender(sessionPane('s-back'));
    expect(document.querySelector(`[data-slot="${LOADING}"]`)).toBe(skeleton);

    act(() => hostSendsChat('s-back'));
    expect(onScreen(LOADING)).toBe(false);
    expect(onScreen(PROMPT)).toBe(true);
    expect(screen.getByRole('textbox')).toBe(field);
    expect((field as HTMLTextAreaElement).value).toBe('typed early');
  });

  // What breaks this: a session stopped and restarted within two minutes of
  // its creation, drawn as a new one.
  it('is the skeleton however lately it was created', () => {
    row = { createdAt: new Date() };
    restarting = true;
    const pane = openSession('s-back-new');
    expect(onScreen(LOADING)).toBe(true);
    expect(onScreen(AGENT_COMING)).toBe(false);

    stopped = false;
    restarting = false;
    pane.rerender(sessionPane('s-back-new'));
    expect(onScreen(LOADING)).toBe(true);
    expect(onScreen(AGENT_COMING)).toBe(false);
  });

  // What breaks this: a composer over a kept conversation, with no terminal to
  // type into, that clears as if the message had gone.
  it('draws a conversation this tab kept at once, and holds back a message sent before the terminal is there', () => {
    hostSendsChat('s-back-kept');
    restarting = true;
    openSession('s-back-kept');
    expect(onScreen(PROMPT)).toBe(true);
    expect(onScreen(LOADING)).toBe(false);
    const field = screen.getByRole('textbox') as HTMLTextAreaElement;
    fireEvent.change(field, { target: { value: 'and the tests' } });
    act(() => void fireEvent.keyDown(field, { key: 'Enter' }));
    expect(field.value).toBe('and the tests');
    expect(onScreen('sessions.chat.loading.sendLater')).toBe(true);
  });

  it('attaches to nothing until it is up', () => {
    restarting = true;
    const pane = openSession('s-back-held');
    expect(held).toBe(true);
    stopped = false;
    restarting = false;
    pane.rerender(sessionPane('s-back-held'));
    expect(held).toBe(false);
  });

  it('says that its row could not be read', () => {
    restarting = true;
    rowError = new Error('no answer');
    openSession('s-back-unread');
    expect(screen.getByRole('alert')).toBeTruthy();
    expect(onScreen(LOADING)).toBe(true);
  });

  // What breaks this: a session stopped before it ever started, whose first
  // launch begins before its restart is answered.
  it('is a start from the moment its host launches it for the first time', () => {
    stopped = false;
    restarting = true;
    opening = true;
    task = { text: PROMPT, files: 0 };
    openSession('s-back-first');
    expect(onScreen(PROMPT)).toBe(true);
    expect(onScreen(AGENT_COMING)).toBe(true);
    fireEvent.click(switchTo('terminal') as HTMLElement);
    expect(onScreen(STEPS)).toBe(true);
    expect(onScreen(TERMINAL_LOADING)).toBe(false);
  });

  it('is the stopped page again when the restart fails', () => {
    restarting = true;
    const pane = openSession('s-back-fails');
    restarting = false;
    restartError = new Error('host refused');
    pane.rerender(sessionPane('s-back-fails'));
    expect(onScreen(STOPPED)).toBe(true);
    expect(onScreen(LOADING)).toBe(false);
  });

  it('is a ghost of the terminal for an agent with no chat', () => {
    agent = 'pi';
    restarting = true;
    const pane = openSession('s-back-pi');
    expect(onScreen(TERMINAL_LOADING)).toBe(true);
    expect(onScreen(STOPPED)).toBe(false);
    expect(onScreen(LOADING)).toBe(false);
    expect(switchTo('chat')).toBeNull();

    stopped = false;
    restarting = false;
    restarted = true;
    hostWrote = false;
    pane.rerender(sessionPane('s-back-pi'));
    // Up, with the picture of the terminal that stopped: not that one, still the ghost.
    expect(onScreen(TERMINAL_LOADING)).toBe(true);
    hostWrote = true;
    pane.rerender(sessionPane('s-back-pi'));
    expect(onScreen(TERMINAL_LOADING)).toBe(false);
  });

  it('draws no ghost over the terminal of a session nobody asked back', () => {
    agent = 'pi';
    stopped = false;
    hostWrote = false;
    openSession('s-was-up');
    expect(onScreen(TERMINAL_LOADING)).toBe(false);
  });

  it('keeps the way to Terminal and back, and offers no install, while it comes back', () => {
    row = { hostId: 'h-1' };
    restarting = true;
    openSession('s-back-switch');
    expect(onScreen(INSTALL)).toBe(false);
    fireEvent.click(switchTo('terminal') as HTMLElement);
    expect(onScreen(TERMINAL_LOADING)).toBe(true);
    fireEvent.click(switchTo('chat') as HTMLElement);
    expect(onScreen(TERMINAL_LOADING)).toBe(false);
    expect(onScreen(LOADING)).toBe(true);
  });
});

/**
 * The regressions: the steps of the start, then "Loading conversation", then
 * "Nothing said yet", then the conversation, each swapped for the next within
 * a second of Send.
 */
describe('a session just started', () => {
  const sent = () => {
    const card = screen
      .getAllByText(PROMPT)
      .find((element) => element.closest('[data-slot="chat-user-message"]'));
    if (!card) throw new Error('what was sent is not on screen');
    return card;
  };
  /** The next moment of the start, on the same pane. */
  const then = (pane: ReturnType<typeof openSession>, key: string) =>
    pane.rerender(sessionPane(key));

  beforeEach(() => {
    opening = true;
    task = { text: PROMPT, files: 0 };
  });

  it('is one chat from the first frame to the first turn, and what was sent never moves', () => {
    const pane = openSession('s-new');
    const first = sent();
    expect(onScreen(AGENT_COMING)).toBe(true);
    expect(switchTo('chat')).toBeTruthy();
    expect(onScreen(STEPS)).toBe(false);

    // The agent is up, and the host has not sent its chat.
    opening = false;
    then(pane, 's-new');
    expect(sent()).toBe(first);
    expect(onScreen(LOADING)).toBe(false);

    // The host sends the chat of an agent that has written nothing down.
    act(() => sessionChatFor('s-new').apply({ reset: true, history: 'end', entries: [] }));
    expect(sent()).toBe(first);
    expect(onScreen(NOTHING_SAID)).toBe(false);

    act(() => hostSendsChat('s-new'));
    expect(sent()).toBe(first);
    expect(screen.getAllByText(PROMPT)).toHaveLength(1);
    expect(onScreen(AGENT_COMING)).toBe(false);
  });

  it('started on no task, says what the start does until the agent is there to talk to', () => {
    task = null;
    const pane = openSession('s-no-task');
    expect(onScreen('sessions.provisioning.title')).toBe(true);
    opening = false;
    then(pane, 's-no-task');
    expect(onScreen('sessions.provisioning.title')).toBe(true);
    expect(onScreen(LOADING)).toBe(false);
    act(() => sessionChatFor('s-no-task').apply({ reset: true, history: 'end', entries: [] }));
    expect(onScreen(NOTHING_SAID)).toBe(true);
  });

  it('shows its steps to a reader who picks Terminal, and keeps the way back to the chat', () => {
    const pane = openSession('s-steps');
    const field = screen.getByRole('textbox');
    fireEvent.change(field, { target: { value: 'typed early' } });
    fireEvent.click(switchTo('terminal') as HTMLElement);
    expect(onScreen(STEPS)).toBe(true);
    fireEvent.click(switchTo('chat') as HTMLElement);
    expect(onScreen(STEPS)).toBe(false);
    expect((screen.getByRole('textbox') as HTMLTextAreaElement).value).toBe('typed early');
    fireEvent.click(switchTo('terminal') as HTMLElement);
    opening = false;
    then(pane, 's-steps');
    expect(onScreen(STEPS)).toBe(false);
    expect(onScreen(PROMPT)).toBe(false);
    fireEvent.click(switchTo('chat') as HTMLElement);
    expect(sent()).toBeTruthy();
  });

  it('shows its steps for an agent with no chat', () => {
    agent = 'pi';
    openSession('s-new-pi');
    expect(onScreen(STEPS)).toBe(true);
  });

  // What breaks this: a composer and a view switch for a session with neither,
  // then the cloud's own pane in their place and what was typed gone.
  it('shows its steps for a session its host starts in the cloud', () => {
    row = { place: 'cloud' };
    openSession('s-new-cloud');
    expect(onScreen(STEPS)).toBe(true);
    expect(switchTo('chat')).toBeNull();
    expect(screen.queryByRole('textbox')).toBeNull();
  });

  it('gives its chat’s place to the steps when it fails', () => {
    const pane = openSession('s-fails');
    expect(onScreen(STEPS)).toBe(false);
    opening = false;
    row = { lifecycle: 'failed' };
    then(pane, 's-fails');
    expect(onScreen(STEPS)).toBe(true);
    expect(onScreen(PROMPT)).toBe(false);
  });

  // What breaks this: Try again, or a reload, that says a conversation loads.
  it('says it starts, not that a conversation loads, before its log answers', () => {
    log = 'unanswered';
    const pane = openSession('s-unread');
    expect(onScreen('sessions.provisioning.title')).toBe(true);
    expect(onScreen(LOADING)).toBe(false);
    log = 'answered';
    then(pane, 's-unread');
    expect(sent()).toBeTruthy();
  });

  // The host makes the pane before the clone, so the row reads `open` for most of a start.
  it('says so too for one opened while its row already reads open', () => {
    opening = false;
    log = 'unanswered';
    row = { createdAt: new Date() };
    openSession('s-open-unread');
    expect(onScreen('sessions.provisioning.title')).toBe(true);
    expect(onScreen(LOADING)).toBe(false);
    // Its host has it already.
    expect(screen.queryByText(/steps.host/)).toBeNull();
    expect(screen.getByText(new RegExp(AGENT_COMING))).toBeTruthy();
  });

  it('counts a start tried again from that attempt', () => {
    task = null;
    row = { createdAt: new Date(Date.now() - 3_600_000) };
    retriedAt = new Date(Date.now() - 20_000);
    openSession('s-retried');
    expect(screen.getByText(new RegExp(AGENT_COMING)).textContent).toMatch(/ 2\ds$/);
  });

  it('says that its row could not be read, over the chat', () => {
    rowError = new Error('no answer');
    openSession('s-row-fails');
    expect(screen.getByRole('alert')).toBeTruthy();
  });

  // What breaks this: Live said of a session that nothing is attached to yet.
  it('says Live only once a terminal is attached', () => {
    const live = 'sessions.session.hostLink.status.live';
    const pane = openSession('s-live');
    expect(onScreen(live)).toBe(false);
    opening = false;
    then(pane, 's-live');
    expect(onScreen(live)).toBe(true);
  });

  it('started on no task, is a wait with a clock once it is a long one', () => {
    task = null;
    row = { createdAt: new Date(Date.now() - 20_000) };
    openSession('s-long');
    const wait = screen
      .getAllByRole('status')
      .find((element) => element.textContent?.includes('sessions.provisioning.title'));
    expect(wait?.getAttribute('aria-busy')).toBe('true');
    expect(wait?.textContent).toMatch(/2\ds/);
  });

  it.each([
    { reads: 'starting', opens: true },
    { reads: 'open', opens: false },
  ])(
    'says so over the chat when its log keeps failing to read, its row $reads',
    ({ reads, opens }) => {
      vi.useFakeTimers();
      log = 'failing';
      opening = opens;
      link = 'connecting';
      row = { createdAt: new Date() };
      openSession(`s-log-fails-${reads}`);
      expect(screen.queryByRole('alert')).toBeNull();
      act(() => vi.advanceTimersByTime(10_000));
      expect(screen.getByRole('alert')).toBeTruthy();
      vi.useRealTimers();
    },
  );

  it.each([{ on: 'a task' }, { on: 'no task' }])(
    'started on $on, says why a first download is slow',
    ({ on }) => {
      if (on === 'no task') task = null;
      downloading = true;
      openSession(`s-download-${on}`);
      expect(onScreen('sessions.provisioning.downloading')).toBe(true);
    },
  );

  // What breaks this: a reload between the agent's launch and its first words
  // that forgets what was sent.
  it('made a moment ago, opens on what was sent though its start is over', () => {
    opening = false;
    row = { createdAt: new Date() };
    openSession('s-reloaded');
    expect(sent()).toBeTruthy();
    expect(onScreen(LOADING)).toBe(false);
  });

  // What breaks this: `/clear` drawn as the session starting over.
  it('is not starting again when its conversation is emptied', () => {
    const pane = openSession('s-cleared');
    opening = false;
    then(pane, 's-cleared');
    act(() => hostSendsChat('s-cleared'));
    act(() => sessionChatFor('s-cleared').apply({ reset: true, history: 'end', entries: [] }));
    expect(onScreen(NOTHING_SAID)).toBe(true);
    expect(onScreen(PROMPT)).toBe(false);

    // Nor when it is left and opened again while it still counts as new.
    pane.unmount();
    row = { createdAt: new Date() };
    openSession('s-cleared');
    expect(onScreen(PROMPT)).toBe(false);
  });

  it('offers no install of the agent until the start is over', () => {
    row = { hostId: 'h-1' };
    const pane = openSession('s-install');
    expect(onScreen(INSTALL)).toBe(false);
    opening = false;
    then(pane, 's-install');
    expect(onScreen(INSTALL)).toBe(true);
  });

  // A host sends no chat to a terminal attached before the session is made.
  it('opened in the middle of it, is told by its log, then shows its chat', () => {
    vi.useFakeTimers();
    opening = false;
    startingStill = true;
    const pane = openSession('s-mid-start');
    act(() => vi.advanceTimersByTime(500));
    act(() => vi.advanceTimersByTime(60_000));
    expect(sent()).toBeTruthy();
    startingStill = false;
    then(pane, 's-mid-start');
    act(() => hostSendsChat('s-mid-start'));
    expect(screen.getAllByText(PROMPT)).toHaveLength(1);
    vi.useRealTimers();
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
    expect(screen.getByText('sessions.chat.terminalWait.description')).toBeTruthy();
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

  it('tells of a question on the screen before the host does, and of the next one once dismissed', () => {
    const { result, rerender } = renderHook(({ asking }) => useTerminalWait(null, false, asking), {
      initialProps: { asking: true },
    });
    screenIsRead();
    expect(result.current.told).toBe(true);
    act(() => result.current.dismiss());
    expect(result.current.told).toBe(false);
    rerender({ asking: false });
    rerender({ asking: true });
    screenIsRead();
    expect(result.current.told).toBe(true);
  });

  // What breaks this: a question answered in the terminal told again while the
  // host has yet to hear that it is over.
  it('says nothing of a wait the screen showed, once the screen has moved on', () => {
    const { result, rerender } = renderHook(({ asking }) => useTerminalWait(since, false, asking), {
      initialProps: { asking: true },
    });
    rerender({ asking: false });
    screenIsRead();
    expect(result.current.told).toBe(false);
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
    // The mocked grid lends the chat no terminal, which files need.
    sessionChatFor('s-upload').connect(() => {});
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

  // What breaks this: a message dropped because its files landed after the
  // session had stopped, with no terminal to type it into.
  it('keeps the words and the file of a message whose session stopped as it uploaded', async () => {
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
    expect(screen.getByText('notes.pdf')).toBeTruthy();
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
