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
});
