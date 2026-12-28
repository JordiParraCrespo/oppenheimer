import { act, cleanup, fireEvent, render, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useBoardMarquee } from '../screens/board/board-columns/hooks/use-board-marquee';
import { useCardSelection } from '../screens/board/board-columns/hooks/use-card-selection';

/**
 * What the board listens for on the window. What breaks this: an Escape that
 * closed something over the board also dropping the picked cards, or a drag
 * that goes on picking after the board has gone.
 */

afterEach(cleanup);

describe('Escape on the board', () => {
  it('clears the picked cards, unless something took the key first', () => {
    const { result } = renderHook(() => useCardSelection(['a', 'b']));
    act(() => result.current.keep(['a']));
    const take = (event: KeyboardEvent) => event.preventDefault();
    document.addEventListener('keydown', take);
    fireEvent.keyDown(document.body, { key: 'Escape' });
    document.removeEventListener('keydown', take);
    expect(result.current.picked).toEqual(['a']);
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(result.current.picked).toEqual([]);
  });
});

describe('a drag on the board', () => {
  it('stops picking when the board unmounts', () => {
    const onPick = vi.fn();
    function Board() {
      const { onPointerDown } = useBoardMarquee({ picked: [], onPick, onClear: vi.fn() });
      return <div data-testid="board" onPointerDown={onPointerDown} />;
    }
    const { getByTestId, unmount } = render(<Board />);
    const at = (clientX: number) => ({ clientX, clientY: 0, button: 0, pointerType: 'mouse' });
    fireEvent.pointerDown(getByTestId('board'), at(0));
    fireEvent.pointerMove(window, at(100));
    expect(onPick).toHaveBeenCalledTimes(1);
    unmount();
    fireEvent.pointerMove(window, at(200));
    expect(onPick).toHaveBeenCalledTimes(1);
  });
});
