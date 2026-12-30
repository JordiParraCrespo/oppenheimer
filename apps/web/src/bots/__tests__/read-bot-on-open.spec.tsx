import { cleanup, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useReadBotOnOpen } from '../bot-chat-body/hooks/use-read-bot-on-open';

/**
 * The open chat is read on the API, so its blue dot (and a failed turn's
 * amber one) goes on every device, as an open session's report is: once per
 * new message, never again for the same one, and not for a bot with nothing
 * to read. A read the API refuses is not asked again in a loop, only when the
 * reader comes back to the tab, and a chat opened behind another tab waits.
 */

const api = vi.hoisted(() => ({ acknowledge: vi.fn(), waiting: false }));

vi.mock('@oppenheimer/frontend-consumer/react', () => ({
  useAcknowledgeBot: () => ({ mutate: api.acknowledge }),
  useBotWaitingOnYou: () => api.waiting,
}));

afterEach(() => {
  cleanup();
  api.acknowledge.mockReset();
  api.waiting = false;
  vi.restoreAllMocks();
});

const at = (ms: number) => new Date(ms);

describe('reading a bot’s chat on open', () => {
  it('reads an unread bot once per message, and a read one never', () => {
    const chat = renderHook((bot) => useReadBotOnOpen(bot), {
      initialProps: { id: 'b1', unread: false, lastActivityAt: at(1_000) },
    });
    expect(api.acknowledge).not.toHaveBeenCalled();

    chat.rerender({ id: 'b1', unread: true, lastActivityAt: at(2_000) });
    chat.rerender({ id: 'b1', unread: true, lastActivityAt: at(2_000) });
    expect(api.acknowledge).toHaveBeenCalledTimes(1);
    expect(api.acknowledge).toHaveBeenCalledWith('b1');

    chat.rerender({ id: 'b1', unread: true, lastActivityAt: at(3_000) });
    expect(api.acknowledge).toHaveBeenCalledTimes(2);
  });

  it('reads a bot that waits on you, so a failed turn’s amber dot goes', () => {
    api.waiting = true;
    renderHook(() => useReadBotOnOpen({ id: 'b1', unread: false, lastActivityAt: at(1_000) }));
    expect(api.acknowledge).toHaveBeenCalledWith('b1');
  });

  const show = (state: 'visible' | 'hidden') => {
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue(state);
    document.dispatchEvent(new Event('visibilitychange'));
  };

  it('tries a refused read again only when the reader comes back to the tab', () => {
    const unread = { id: 'b1', unread: true, lastActivityAt: at(1_000) };
    const chat = renderHook((bot) => useReadBotOnOpen(bot), { initialProps: unread });
    // Drawn as read at once, then refused and put back.
    chat.rerender({ ...unread, unread: false });
    chat.rerender(unread);
    expect(api.acknowledge).toHaveBeenCalledTimes(1);

    show('hidden');
    show('visible');
    expect(api.acknowledge).toHaveBeenCalledTimes(2);
    chat.unmount();
    show('hidden');
    show('visible');
    expect(api.acknowledge).toHaveBeenCalledTimes(2);
  });

  it('leaves a chat opened behind another tab unread until it is in front', () => {
    show('hidden');
    renderHook(() => useReadBotOnOpen({ id: 'b1', unread: true, lastActivityAt: at(1_000) }));
    expect(api.acknowledge).not.toHaveBeenCalled();
    show('visible');
    expect(api.acknowledge).toHaveBeenCalledExactlyOnceWith('b1');
  });
});
