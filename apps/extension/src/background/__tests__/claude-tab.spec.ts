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

  it('drops a tab of its own that stopped loading, and opens a fresh one for every retry', async () => {
    vi.useFakeTimers();
    const remove = vi.fn(async () => {});
    let tabs = 7;
    // While claude.ai will not load, no tab this opens finishes loading.
    let down = false;
    const tab: { answer?: (answer: unknown) => void } = {};
    vi.stubGlobal('chrome', {
      tabs: {
        query: async () => [],
        create: async () => {
          tabs += 1;
          return { id: tabs };
        },
        get: async (id: number) => ({ id, status: down ? 'loading' : 'complete' }),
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
    // Tab 8 stops loading; a reply is retried every 30 s, inside its idle minute.
    down = true;
    for (let retry = 0; retry < 3; retry += 1) {
      const post = postFromClaudeTab('https://claude.ai/v1/x', {}, {});
      await vi.advanceTimersByTimeAsync(21_000);
      expect(await post).toEqual({ status: 0 });
      await vi.advanceTimersByTimeAsync(9_000);
    }
    // Breaks if a dead tab is kept while retries keep coming: the idle timer,
    // stopped for each, never fires, and every reply is refused for good.
    expect(remove).toHaveBeenCalledWith(8);
    // claude.ai is back: the next retry opens a fresh tab, which answers.
    down = false;
    const next = postFromClaudeTab('https://claude.ai/v1/x', {}, {});
    await vi.advanceTimersByTimeAsync(0);
    tab.answer?.({ status: 200 });
    expect(await next).toEqual({ status: 200 });
  });
});
