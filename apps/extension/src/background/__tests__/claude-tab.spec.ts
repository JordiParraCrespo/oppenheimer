import { afterEach, describe, expect, it, vi } from 'vitest';

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.resetModules();
});

describe('posting from a claude.ai tab of the extension’s own', () => {
  it('does not close its tab while a post is on its way', async () => {
    vi.useFakeTimers();
    const remove = vi.fn(async () => {});
    const tab: { answer?: (answer: unknown) => void } = {};
    vi.stubGlobal('chrome', {
      tabs: {
        // No claude.ai tab of the person's own is open.
        query: async () => [],
        create: async () => ({ id: 7 }),
        get: async () => ({ id: 7, status: 'complete' }),
        remove,
        onUpdated: { addListener: () => {}, removeListener: () => {} },
        sendMessage: () =>
          new Promise((resolve) => {
            tab.answer = resolve;
          }),
      },
    });
    const { postFromClaudeTab } = await import('../claude-tab');

    const first = postFromClaudeTab('https://claude.ai/v1/x', {}, {});
    await vi.advanceTimersByTimeAsync(0);
    tab.answer?.({ status: 200 });
    await first;
    // Just before its idle close, a second post reuses the tab and is slow.
    await vi.advanceTimersByTimeAsync(59_000);
    const second = postFromClaudeTab('https://claude.ai/v1/x', {}, {});
    await vi.advanceTimersByTimeAsync(5_000);
    // Breaks if the first post's idle timer stays armed through the second:
    // the tab closes under it, and a reply that may not have gone reads as sent.
    expect(remove).not.toHaveBeenCalled();
    tab.answer?.({ status: 200 });
    expect(await second).toEqual({ status: 200 });
    // Idle again, it goes a minute after its last post.
    await vi.advanceTimersByTimeAsync(60_000);
    expect(remove).toHaveBeenCalledWith(7);
  });

  it('closes a tab of its own that stopped loading, and opens a fresh one for the next post', async () => {
    vi.useFakeTimers();
    const remove = vi.fn(async () => {});
    let tabs = 7;
    let loading = false;
    const tab: { answer?: (answer: unknown) => void } = {};
    vi.stubGlobal('chrome', {
      tabs: {
        query: async () => [],
        create: async () => {
          tabs += 1;
          loading = false;
          return { id: tabs };
        },
        get: async (id: number) => ({ id, status: loading ? 'loading' : 'complete' }),
        remove,
        onUpdated: { addListener: () => {}, removeListener: () => {} },
        sendMessage: () =>
          new Promise((resolve) => {
            tab.answer = resolve;
          }),
      },
    });
    const { postFromClaudeTab } = await import('../claude-tab');

    const first = postFromClaudeTab('https://claude.ai/v1/x', {}, {});
    await vi.advanceTimersByTimeAsync(0);
    tab.answer?.({ status: 200 });
    await first;
    // The tab stops loading: the next post waits for it, then gives up.
    loading = true;
    const stuck = postFromClaudeTab('https://claude.ai/v1/x', {}, {});
    await vi.advanceTimersByTimeAsync(21_000);
    expect(await stuck).toEqual({ status: 0 });
    // Breaks if its idle timer stays stopped: the dead tab is kept for good
    // and every later reply is refused.
    await vi.advanceTimersByTimeAsync(60_000);
    expect(remove).toHaveBeenCalledWith(8);
    const next = postFromClaudeTab('https://claude.ai/v1/x', {}, {});
    await vi.advanceTimersByTimeAsync(0);
    tab.answer?.({ status: 200 });
    expect(await next).toEqual({ status: 200 });
  });
});
