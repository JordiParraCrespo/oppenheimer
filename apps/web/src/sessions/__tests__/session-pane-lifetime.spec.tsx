import type { DeviceStream } from '@oppenheimer/frontend-consumer';
import { sessionEntity } from '@oppenheimer/frontend-consumer/testing';
import { activeAccountStore } from '@oppenheimer/frontend-core';
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useSessionChat } from '../hooks/use-session-chat';
import { sessionDrafts } from '../lib/session-drafts';
import { useReadOnOpen } from '../session-pane/hooks/use-read-on-open';
import { useSessionAttention } from '../session-pane/hooks/use-session-attention';
import { useCloudSessionChat } from '../session-pane/session-cloud-chat/hooks/use-cloud-session-chat';
import { useSessionDevice } from '../session-pane/session-side-pane/session-device/hooks/use-session-device';

/**
 * What a session's pane holds open while it is drawn. The regressions: a
 * socket or a poll left running by a pane that closed before it had loaded, a
 * span of attention cut in two by a changed setting or lost at the end, and a
 * finished turn read behind the reader's back.
 */

const record = vi.fn(async (..._args: unknown[]) => {});
const acknowledge = vi.fn();
let openDevice: () => Promise<DeviceStream>;
type CloudFeed = { onReplyFailed: (error: unknown, text: string) => void };
let openCloudChat: (chat: unknown, feed: CloudFeed) => Promise<{ start: () => () => void }>;
vi.mock('@oppenheimer/frontend-consumer/react', () => ({
  useRecordSessionAttention: () => record,
  useAcknowledgeSessionReport: () => ({ mutate: acknowledge }),
  useSessionDeviceStream: () => openDevice,
  useCloudChatFeed: () => openCloudChat,
}));
let attentionIdleSeconds: number;
vi.mock('@oppenheimer/frontend-core/react', async (original) => ({
  ...(await original<typeof import('@oppenheimer/frontend-core/react')>()),
  useUserSettings: () => ({ data: { attentionIdleSeconds } }),
}));

let visibility: DocumentVisibilityState;
const turnTab = (next: DocumentVisibilityState) => {
  visibility = next;
  act(() => void document.dispatchEvent(new Event('visibilitychange')));
};

beforeEach(() => {
  visibility = 'visible';
  attentionIdleSeconds = 60;
  vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => visibility);
  vi.spyOn(document, 'hasFocus').mockReturnValue(true);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  record.mockClear();
  acknowledge.mockClear();
});

describe('useReadOnOpen', () => {
  const at = (ms: number) =>
    sessionEntity({ id: 's1', state: 'ready-for-review', lastEventAt: new Date(ms) });

  it('waits for the reader to come back to the tab, and tries once per return', () => {
    visibility = 'hidden';
    const { rerender, unmount } = renderHook(({ session }) => useReadOnOpen(session), {
      initialProps: { session: at(1) },
    });
    expect(acknowledge).not.toHaveBeenCalled();
    turnTab('visible');
    expect(acknowledge).toHaveBeenCalledTimes(1);
    rerender({ session: at(1) });
    expect(acknowledge).toHaveBeenCalledTimes(1);
    rerender({ session: at(2) });
    expect(acknowledge).toHaveBeenCalledTimes(2);
    turnTab('hidden');
    turnTab('visible');
    expect(acknowledge).toHaveBeenCalledTimes(3);
    unmount();
    turnTab('hidden');
    turnTab('visible');
    expect(acknowledge).toHaveBeenCalledTimes(3);
  });
});

describe('useSessionAttention', () => {
  it('counts one span under a changed threshold, and sends the rest as the pane goes', () => {
    vi.useFakeTimers({ now: new Date('2026-01-01T10:00:00Z') });
    const { rerender, unmount } = renderHook(() => useSessionAttention('s1'));
    act(() => vi.advanceTimersByTime(30_000));
    expect(record).toHaveBeenCalledTimes(1);
    attentionIdleSeconds = 5;
    rerender();
    // Typing the terminal keeps from bubbling still counts as input.
    const terminal = document.body.appendChild(document.createElement('div'));
    terminal.addEventListener('keydown', (event) => event.stopPropagation());
    terminal.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true }));
    act(() => vi.advanceTimersByTime(20_000));
    unmount();
    terminal.remove();
    expect(record).toHaveBeenCalledTimes(2);
    const [first, last] = record.mock.calls;
    expect(last[1]).toBe(first[1]);
    expect(last[2]).toMatchObject([{ openSeconds: 50, attendedSeconds: 35 }]);
    expect(last[3]).toBe(true);
    vi.advanceTimersByTime(60_000);
    expect(record).toHaveBeenCalledTimes(2);
  });

  it('starts a new span for another session, and counts nothing when told not to', () => {
    vi.useFakeTimers({ now: new Date('2026-01-01T10:00:00Z') });
    const { rerender } = renderHook(({ id, on }) => useSessionAttention(id, on), {
      initialProps: { id: 's1', on: true },
    });
    act(() => vi.advanceTimersByTime(10_000));
    rerender({ id: 's2', on: true });
    act(() => vi.advanceTimersByTime(10_000));
    rerender({ id: 's2', on: false });
    act(() => vi.advanceTimersByTime(60_000));
    expect(record.mock.calls.map(([id]) => id)).toEqual(['s1', 's2']);
    expect(record.mock.calls[0][1]).not.toBe(record.mock.calls[1][1]);
  });
});

describe('useSessionDevice', () => {
  function fakeDevice() {
    let onFrame: (frame: Blob, drawn: () => void) => void = () => {};
    const stream = {
      onStatus: () => () => {},
      onDevice: () => () => {},
      onFrame: (listener: typeof onFrame) => {
        onFrame = listener;
        return () => {};
      },
      input: vi.fn(),
      select: vi.fn(),
      refresh: vi.fn(),
      dispose: vi.fn(),
    };
    return {
      stream: stream as unknown as DeviceStream & { dispose: typeof stream.dispose },
      frame: (credit: () => void) => act(() => onFrame(new Blob(), credit)),
    };
  }

  it('disposes a stream that arrives after the pane closed', async () => {
    const { stream } = fakeDevice();
    openDevice = async () => stream;
    const { unmount } = renderHook(() => useSessionDevice('s1'));
    unmount();
    await act(async () => {});
    expect(stream.dispose).toHaveBeenCalledTimes(1);
  });

  it('credits every frame once and revokes each picture it made', async () => {
    let made = 0;
    const live = new Set<string>();
    URL.createObjectURL = () => {
      made += 1;
      live.add(`blob:${made}`);
      return `blob:${made}`;
    };
    URL.revokeObjectURL = (url) => void live.delete(url);
    const { stream, frame } = fakeDevice();
    openDevice = async () => stream;
    const { result, unmount } = renderHook(() => useSessionDevice('s1'));
    await act(async () => {});
    const credits = [vi.fn(), vi.fn(), vi.fn()];
    frame(credits[0]);
    act(() => result.current.frame?.drawn());
    frame(credits[1]);
    frame(credits[2]);
    expect(credits.map((credit) => credit.mock.calls.length)).toEqual([1, 1, 0]);
    expect([...live]).toEqual(['blob:1', 'blob:3']);
    unmount();
    expect(live.size).toBe(0);
    expect(stream.dispose).toHaveBeenCalledTimes(1);
  });
});

describe('useSessionChat', () => {
  const working = JSON.stringify({
    type: 'user',
    uuid: 'u1',
    message: { role: 'user', content: 'Audit the repo' },
  });

  // What breaks this: a message waiting for the agent, gone with the pane
  // though its field had already been emptied.
  it('gives messages still queued for the agent back to the composer as the pane goes', () => {
    activeAccountStore.setState({ accountId: 'account-1' });
    const { result, unmount } = renderHook(() => useSessionChat('q1', 'q1'));
    const typed: string[] = [];
    result.current.connect((data) => typed.push(data));
    result.current.apply({ reset: true, entries: [working] });
    result.current.post('Then rename it');
    result.current.post('/review the auth module');
    result.current.post('/compact');
    expect(result.current.snapshot().queued).toHaveLength(3);
    sessionDrafts.write('q1', 'Being written');
    // A switch of account changes the tab's before its panes go.
    activeAccountStore.setState({ accountId: 'account-2' });
    unmount();
    expect(sessionDrafts.read('q1')).toBe('');
    activeAccountStore.setState({ accountId: 'account-1' });
    expect(sessionDrafts.read('q1')).toBe('Then rename it\n/review the auth module\nBeing written');
    expect(typed).toEqual([]);
  });

  it('keeps a guest’s queued messages nowhere', () => {
    const { result, unmount } = renderHook(() => useSessionChat('share:q2'));
    result.current.connect(() => {});
    result.current.apply({ reset: true, entries: [working] });
    result.current.post('Then rename it');
    unmount();
    expect(sessionDrafts.read('share:q2')).toBe('');
  });
});

describe('useCloudSessionChat', () => {
  it('starts one feed, stops it with the pane, and never starts one that loads too late', async () => {
    const stop = vi.fn();
    const start = vi.fn(() => stop);
    openCloudChat = async () => ({ start });
    const late = renderHook(() => useCloudSessionChat('c1'));
    late.unmount();
    await act(async () => {});
    expect(start).not.toHaveBeenCalled();

    const pane = renderHook(() => useCloudSessionChat('c1'));
    await act(async () => {});
    pane.rerender();
    await act(async () => {});
    expect(start).toHaveBeenCalledTimes(1);
    expect(stop).not.toHaveBeenCalled();
    pane.unmount();
    expect(stop).toHaveBeenCalledTimes(1);
  });

  // What breaks this: a reply the API refused, whose words are then in neither
  // the chat nor the field; or that takes the place of what is written since.
  it('gives the words of a reply that failed back to the composer that wrote them', async () => {
    let fail: CloudFeed['onReplyFailed'] = () => {};
    openCloudChat = async (_chat, feed) => {
      fail = feed.onReplyFailed;
      return { start: () => () => {} };
    };
    activeAccountStore.setState({ accountId: 'account-1' });
    const pane = renderHook(() => useCloudSessionChat('c2'));
    await act(async () => {});
    const refused = new Error('offline');
    act(() => fail(refused, 'Then rename it'));
    expect(pane.result.current.failure).toBe(refused);
    expect(sessionDrafts.read('c2')).toBe('Then rename it');
    sessionDrafts.write('c2', 'Then rename it\nBeing written');
    act(() => fail(refused, 'And tag it'));
    expect(sessionDrafts.read('c2')).toBe('Then rename it\nAnd tag it\nBeing written');

    activeAccountStore.setState({ accountId: 'account-2' });
    act(() => fail(refused, 'And ship it'));
    expect(sessionDrafts.read('c2')).toBe('');
    activeAccountStore.setState({ accountId: null });
  });
});
