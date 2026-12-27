import { act, cleanup, fireEvent, renderHook } from '@testing-library/react';
import { useState } from 'react';
import { flushSync } from 'react-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useInboxKeys, useInboxSelectKeys } from '../hooks/use-inbox-keys';
import type { useInboxMarks } from '../hooks/use-inbox-marks';
import { useInboxSelecting } from '../inbox-list-body/hooks/use-inbox-selecting';
import { taskItem } from './inbox-items.spec-support';

/**
 * The Inbox's keys on the document. What breaks this: a listener swapped when
 * its handlers change, so an Escape the selection answered first (it clears
 * the checked rows, and React draws that before the next listener) misses the
 * Inbox's and leaves the bar up at "0 selected"; or a key that acts through
 * the handlers of an earlier render.
 */

const stops: (() => void)[] = [];
afterEach(() => {
  cleanup();
  for (const stop of stops.splice(0)) stop();
});

const press = (key: string) => !fireEvent.keyDown(document.body, { key });

describe('useInboxSelectKeys', () => {
  it('still hears the Escape whose first listener drew new handlers', () => {
    const left: number[] = [];
    let setChecked: (checked: number) => void = () => {};
    const first = () => flushSync(() => setChecked(0));
    document.addEventListener('keydown', first);
    stops.push(() => document.removeEventListener('keydown', first));
    renderHook(() => {
      const [checked, set] = useState(2);
      setChecked = set;
      useInboxSelectKeys({ onToggle: null, onLeave: () => left.push(checked) });
    });

    expect(press('Escape')).toBe(true);
    expect(left).toEqual([0]);
  });

  it('leaves alone an Escape something else took', () => {
    const onLeave = vi.fn();
    const first = (event: KeyboardEvent) => event.preventDefault();
    document.addEventListener('keydown', first);
    stops.push(() => document.removeEventListener('keydown', first));
    renderHook(() => useInboxSelectKeys({ onToggle: null, onLeave }));
    press('Escape');
    expect(onLeave).not.toHaveBeenCalled();
  });
});

describe('selecting in the Inbox list', () => {
  const item = taskItem();
  const marks = { apply: vi.fn() } as unknown as ReturnType<typeof useInboxMarks>;

  it.each([
    ['with an item on the deck', item],
    ['with none', null],
  ])('leaves selecting on one Escape, %s', (_, current) => {
    const { result } = renderHook(() => useInboxSelecting({ open: [item], current, marks }));
    act(() => result.current.selection.toggle(item.key, true));
    act(() => result.current.start());
    expect(result.current.picked).toEqual([item]);

    press('Escape');

    expect(result.current.picked).toEqual([]);
    expect(result.current.selecting).toBe(false);
  });
});

describe('useInboxKeys', () => {
  it('acts through the handlers on screen, and on nothing once there are none', () => {
    const said: string[] = [];
    const handlers = (name: string) => ({
      onDone: () => said.push(`${name} done`),
      onNext: () => said.push(`${name} next`),
      onPrevious: () => said.push(`${name} previous`),
      onAnswer: (n: number) => n === 1,
    });
    const { rerender } = renderHook(({ on }) => useInboxKeys(on), {
      initialProps: { on: handlers('a') as ReturnType<typeof handlers> | null },
    });
    press('e');
    rerender({ on: handlers('b') });
    press('j');
    press('ArrowLeft');
    expect(said).toEqual(['a done', 'b next', 'b previous']);
    // A digit with no answer of that number stays the browser's.
    expect(press('1')).toBe(true);
    expect(press('2')).toBe(false);

    rerender({ on: null });
    expect(press('e')).toBe(false);
    expect(said).toHaveLength(3);
  });
});
