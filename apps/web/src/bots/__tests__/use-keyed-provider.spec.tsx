import type { BotProvider } from '@oppenheimer/shared/schemas/bot';
import { renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useKeyedProvider } from '../bot-chat-body/hooks/use-keyed-provider';

/**
 * A bot on a provider with no key moves to one that has a key. What breaks
 * this: a move the API refuses, which puts the bot back where it was, asked
 * again and again; or a move made on a list of keys read before the chat opened.
 */

type Row = { provider: string; configured: boolean };
const keys = vi.hoisted(() => ({ rows: [] as Row[], fetched: true }));

vi.mock('@oppenheimer/frontend-consumer/react', () => ({
  useModelProviders: ({ select }: { select: (rows: Row[]) => unknown }) => ({
    data: select(keys.rows),
    isFetchedAfterMount: keys.fetched,
  }),
}));

const onMove = vi.fn();
const openOn = (provider: BotProvider) =>
  renderHook((current: BotProvider) => useKeyedProvider(current, onMove), {
    initialProps: provider,
  });

afterEach(() => {
  onMove.mockReset();
  keys.fetched = true;
});

describe('useKeyedProvider', () => {
  it('asks for a move once, though a refusal puts the bot back', () => {
    keys.rows = [{ provider: 'openai', configured: true }];
    const chat = openOn('anthropic');
    expect(onMove).toHaveBeenCalledExactlyOnceWith({ provider: 'openai', model: null });

    // Moved at once, then snapped back.
    chat.rerender('openai');
    chat.rerender('anthropic');
    expect(onMove).toHaveBeenCalledOnce();
  });

  it('waits for the keys read since the chat opened', () => {
    keys.rows = [{ provider: 'openai', configured: true }];
    keys.fetched = false;
    const chat = openOn('anthropic');
    expect(onMove).not.toHaveBeenCalled();

    keys.fetched = true;
    chat.rerender('anthropic');
    expect(onMove).toHaveBeenCalledOnce();
  });
});
