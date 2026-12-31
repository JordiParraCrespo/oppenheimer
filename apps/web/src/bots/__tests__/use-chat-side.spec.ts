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

  it('goes back to the row of the file that was opened, whichever file is open by then', async () => {
    const { result } = renderHook(() => useChatSide());
    const row = button();
    row.focus();
    act(() => result.current.openFile('soul'));
    act(() => result.current.setFull(true));
    button().focus();
    act(() => result.current.switchFile('instructions'));
    expect(result.current.view).toMatchObject({ kind: 'file', file: 'instructions', full: true });
    act(() => result.current.close());
    await nextFrame();
    expect(document.activeElement).toBe(row);
    // The next file opens beside the chat again, not over it.
    act(() => result.current.openFile('soul'));
    expect(result.current.view).toMatchObject({ full: false });
  });

  it('goes to the next row when the one that opened a file is gone with it', async () => {
    const { result } = renderHook(() => useChatSide());
    const [row, next] = [button(), button()];
    row.after(next);
    row.focus();
    act(() => result.current.openFile('skill:s1'));
    row.remove();
    act(() => result.current.close());
    await nextFrame();
    expect(document.activeElement).toBe(next);
  });

  // What breaks this: a skill saved after its editor closed opening over what is read by then.
  it('turns the new skill that is open into the one saved, and nothing else', () => {
    const { result } = renderHook(() => useChatSide());
    act(() => result.current.openFile('skill:new'));
    act(() => result.current.skillAdded('s1'));
    expect(result.current.view).toMatchObject({ file: 'skill:s1', editor: 'skill:new' });
    act(() => result.current.switchFile('soul'));
    act(() => result.current.skillAdded('s2'));
    expect(result.current.view).toMatchObject({ file: 'soul', editor: 'soul' });
    act(() => result.current.close());
    act(() => result.current.skillAdded('s3'));
    expect(result.current.view).toBeNull();
  });
});
