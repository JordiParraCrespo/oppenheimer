import type { SessionStream, StreamEnd, StreamStatus } from '@oppenheimer/frontend-consumer';
import { act, cleanup, render } from '@testing-library/react';
import { StrictMode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useSessionChat } from '../hooks/use-session-chat';
import { DIAL_GRACE_MS, RECONNECTED_FOR_MS } from '../lib/host-link-phase';
import { sessionChatFor } from '../lib/session-chats';
import { requestTerminal } from '../lib/terminal-requests';
import { useTerminal } from '../session-terminal/hooks/use-terminal';

/**
 * One terminal owns one stream, and its chat shares it. The regressions: a
 * teardown out of order (the stream disposed while the chat still types into
 * it, the grid gone before its picture is kept), a terminal rebuilt by a
 * render that changed nothing it was built from, one that is not rebuilt when
 * something did change, and input run before the host can hear it.
 */

let log: string[] = [];
let firstOutput: (() => void)[] = [];
vi.mock('../session-terminal/lib/terminal-runtime', () => ({
  mountSessionTerminal: (
    _container: HTMLElement,
    _stream: SessionStream,
    options: { onFirstOutput?: () => void },
  ) => {
    log.push('mount');
    firstOutput.push(() => options.onFirstOutput?.());
    return () => log.push('unmount');
  },
}));
vi.mock('@oppenheimer/frontend-core/react', async (original) => ({
  ...(await original<typeof import('@oppenheimer/frontend-core/react')>()),
  useFeatureFlag: () => false,
}));

let presence: { data?: { name: string; online: boolean }; dataUpdatedAt: number };
vi.mock('@oppenheimer/frontend-consumer/react', () => ({ useHostPresence: () => presence }));

function tell<T>(listeners: Set<(value: T) => void>, value: T) {
  act(() => {
    for (const listener of listeners) listener(value);
  });
}

function fakeStream() {
  const status = new Set<(status: StreamStatus) => void>();
  const ends = new Set<(reason: StreamEnd) => void>();
  const stream = {
    onData: () => () => {},
    onEnd: (listener: (reason: StreamEnd) => void) => {
      ends.add(listener);
      return () => {
        log.push('off end');
        ends.delete(listener);
      };
    },
    onStatus: (listener: (status: StreamStatus) => void) => {
      listener('connecting');
      status.add(listener);
      return () => {
        log.push('off status');
        status.delete(listener);
      };
    },
    onChat: () => () => log.push('off chat'),
    send: vi.fn(),
    resize: () => {},
    reconnectNow: vi.fn(),
    dispose: vi.fn(() => log.push('dispose')),
  } satisfies SessionStream;
  return {
    stream,
    emit: (next: StreamStatus) => tell(status, next),
    end: (reason: StreamEnd) => tell(ends, reason),
  };
}

let opened: ReturnType<typeof fakeStream>[] = [];
const openStream = () => {
  const next = fakeStream();
  opened.push(next);
  return next.stream;
};

type Options = NonNullable<Parameters<typeof useTerminal>[1]>;
type Chat = NonNullable<Options['chat']>;
let terminal: ReturnType<typeof useTerminal>;

function Terminal({
  createStream = openStream,
  ...options
}: Options & { createStream?: () => SessionStream }) {
  terminal = useTerminal(createStream, options);
  return <div ref={terminal.containerRef} />;
}

function Pane({ chatKey }: { chatKey: string }) {
  const chat = useSessionChat(chatKey);
  return <Terminal chat={{ chat }} />;
}

const host = () => opened[opened.length - 1];

beforeEach(() => {
  log = [];
  opened = [];
  firstOutput = [];
  presence = { dataUpdatedAt: 0 };
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('a terminal and the chat on its stream', () => {
  it('lets go in order: the chat, the stream’s listeners, the grid, then the stream', () => {
    const chat = sessionChatFor('order');
    const connect = chat.connect.bind(chat);
    vi.spyOn(chat, 'connect').mockImplementation((...args) => {
      const release = connect(...args);
      return () => {
        log.push('release');
        release();
      };
    });
    const detach = chat.detach.bind(chat);
    vi.spyOn(chat, 'detach').mockImplementation(() => {
      log.push('detach');
      detach();
    });
    const { unmount } = render(<Pane chatKey="order" />);
    log = [];
    unmount();
    expect(log).toEqual([
      'detach',
      'off status',
      'off chat',
      'release',
      'off end',
      'unmount',
      'dispose',
    ]);
  });

  it('holds one live stream after StrictMode mounts it twice', () => {
    render(
      <StrictMode>
        <Terminal />
      </StrictMode>,
    );
    expect(opened).toHaveLength(2);
    expect(opened[0].stream.dispose).toHaveBeenCalledTimes(1);
    expect(opened[1].stream.dispose).not.toHaveBeenCalled();
  });
});

describe('what a terminal is built from', () => {
  const chat: Chat = {
    chat: sessionChatFor('built'),
    clear: { kind: 'a' } as unknown as Chat['clear'],
    bracketed: false,
    permission: { kind: 'b' } as unknown as Chat['permission'],
  };
  const base: Options = {
    agentWindow: true,
    readOnly: false,
    snapshotKey: 'k',
    chat,
  };

  it('is kept by a render that changes none of it', () => {
    const { rerender } = render(<Terminal {...base} />);
    rerender(
      <Terminal {...base} chat={{ ...chat }} onEnd={() => {}} onFiles={() => {}} hostId="h" />,
    );
    expect(opened).toHaveLength(1);
  });

  it.each<[string, Options & { createStream?: () => SessionStream }]>([
    ['another stream', { createStream: () => openStream() }],
    ['another window', { agentWindow: false }],
    ['watching only', { readOnly: true }],
    ['another picture', { snapshotKey: 'k2' }],
    ['another chat', { chat: { ...chat, chat: sessionChatFor('built-2') } }],
    ['another way to clear', { chat: { ...chat, clear: { ...chat.clear } as Chat['clear'] } }],
    ['another key to stop', { chat: { ...chat, stop: '\u0003' } }],
    ['another way to paste', { chat: { ...chat, bracketed: true } }],
    [
      'another dialog',
      { chat: { ...chat, permission: { ...chat.permission } as Chat['permission'] } },
    ],
  ])('opens a new stream for %s, once the last is disposed', (_name, change) => {
    const { rerender } = render(<Terminal {...base} />);
    log = [];
    rerender(<Terminal {...base} {...change} />);
    expect(opened).toHaveLength(2);
    expect(log.indexOf('dispose')).toBeLessThan(log.indexOf('mount'));
    // The same thing again after another is a new stream too.
    rerender(<Terminal {...base} />);
    expect(opened).toHaveLength(3);
  });

  it('tells the latest onEnd, and opens a new stream when retried after an end', () => {
    const first = vi.fn();
    const latest = vi.fn();
    const { rerender } = render(<Terminal onEnd={first} />);
    rerender(<Terminal onEnd={latest} />);
    opened[0].end('exited' as unknown as StreamEnd);
    expect(first).not.toHaveBeenCalled();
    expect(latest).toHaveBeenCalledTimes(1);

    act(() => terminal.retryNow());
    expect(opened).toHaveLength(2);
    expect(opened[0].stream.dispose).toHaveBeenCalledTimes(1);
    expect(terminal.ended).toBeNull();
  });
});

describe('input asked of a terminal', () => {
  it('waits for the host’s first write on a live link, runs once, and hears later asks', () => {
    render(<Terminal requests={{ sessionId: 's-ask', window: 3 }} />);
    act(() => requestTerminal('s-ask', 3, 'one'));
    const { send } = host().stream;
    host().emit('live');
    expect(send).not.toHaveBeenCalled();
    act(() => firstOutput[0]());
    expect(send.mock.calls).toEqual([['\x15one\r']]);

    host().emit('offline');
    act(() => requestTerminal('s-ask', 3, 'two'));
    expect(send).toHaveBeenCalledTimes(1);
    host().emit('live');
    expect(send).toHaveBeenLastCalledWith('\x15two\r');
    act(() => requestTerminal('s-ask', 3, 'three'));
    expect(send).toHaveBeenLastCalledWith('\x15three\r');
    expect(send).toHaveBeenCalledTimes(3);
  });
});

describe('what a terminal says of its link', () => {
  it('calls a dial slow only after its own grace, each time it dials', () => {
    vi.useFakeTimers();
    render(<Terminal />);
    act(() => vi.advanceTimersByTime(DIAL_GRACE_MS - 1));
    expect(terminal.slowDial).toBe(false);
    act(() => vi.advanceTimersByTime(1));
    expect(terminal.slowDial).toBe(true);

    host().emit('live');
    expect(terminal.slowDial).toBe(false);
    host().emit('connecting');
    expect(terminal.slowDial).toBe(false);
    act(() => vi.advanceTimersByTime(DIAL_GRACE_MS));
    expect(terminal.slowDial).toBe(true);
  });

  // What breaks this: a terminal attached before its session is made, which the
  // host sends no chat to, or one called slow though nothing was dialled.
  it('attaches to nothing while held, and counts its dial from when it is let go', () => {
    vi.useFakeTimers();
    const { rerender } = render(<Terminal held />);
    act(() => vi.advanceTimersByTime(DIAL_GRACE_MS * 2));
    expect(opened).toHaveLength(0);
    expect(log).toEqual([]);
    expect(terminal.slowDial).toBe(false);
    rerender(<Terminal held={false} />);
    expect(opened).toHaveLength(1);
    expect(log).toEqual(['mount']);
    act(() => vi.advanceTimersByTime(DIAL_GRACE_MS - 1));
    expect(terminal.slowDial).toBe(false);
    act(() => vi.advanceTimersByTime(1));
    expect(terminal.slowDial).toBe(true);
  });

  it('keeps a slow dial slow through a drop that never reached the screen', () => {
    vi.useFakeTimers();
    render(<Terminal />);
    act(() => vi.advanceTimersByTime(DIAL_GRACE_MS));
    act(() => {
      host().emit('offline');
      host().emit('connecting');
    });
    expect(terminal.slowDial).toBe(true);
  });

  it('says it reconnected for a moment', () => {
    vi.useFakeTimers();
    render(<Terminal />);
    host().emit('offline');
    host().emit('live');
    expect(terminal.reconnected).toBe(true);
    act(() => vi.advanceTimersByTime(RECONNECTED_FOR_MS));
    expect(terminal.reconnected).toBe(false);
  });

  it('redials once each time its host comes back', () => {
    const { rerender } = render(<Terminal hostId="h" />);
    const back = () => {
      host().emit('offline');
      presence = { data: { name: 'laptop', online: true }, dataUpdatedAt: Date.now() + 1000 };
      rerender(<Terminal hostId="h" onEnd={() => {}} />);
      rerender(<Terminal hostId="h" />);
    };
    back();
    expect(host().stream.reconnectNow).toHaveBeenCalledTimes(1);
    host().emit('live');
    back();
    expect(host().stream.reconnectNow).toHaveBeenCalledTimes(2);
  });
});
