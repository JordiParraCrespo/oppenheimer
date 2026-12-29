import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { useChatSide } from '../screens/bot-chat/bot-chat-pane/hooks/use-chat-side';

/**
 * Closing what stands beside the chat gives the focus back to what opened it.
 * What breaks this: a session opened from the chat while the feed shows
 * sending the reader to the feed's row, or one opened from the feed, whose
 * rows are gone, leaving the focus nowhere.
 */

afterEach(() => {
  cleanup();
  document.body.replaceChildren();
});

function button(): HTMLButtonElement {
  const element = document.body.appendChild(document.createElement('button'));
  return element;
}

const nextFrame = () => new Promise((resolve) => requestAnimationFrame(resolve));

describe('useChatSide', () => {
  function overTheFeed() {
    const feedOpener = button();
    const { result } = renderHook(() => useChatSide());
    feedOpener.focus();
    act(() => result.current.openFeed());
    return { result, feedOpener };
  }

  it('goes back to the line in the chat that opened the session over the feed', async () => {
    const { result } = overTheFeed();
    const line = button();
    line.focus();
    act(() => result.current.openSession('s1'));
    act(() => result.current.close());
    await nextFrame();
    expect(document.activeElement).toBe(line);
  });

  it('goes back to what opened the feed when the feed row that opened the session is gone', async () => {
    const { result, feedOpener } = overTheFeed();
    const feedRow = button();
    feedRow.focus();
    act(() => result.current.openSession('s1'));
    feedRow.remove();
    act(() => result.current.close());
    await nextFrame();
    expect(document.activeElement).toBe(feedOpener);
  });
});
