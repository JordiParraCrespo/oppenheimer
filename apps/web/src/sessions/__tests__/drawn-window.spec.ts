// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { firstDrawn, heldTurn, TURNS_SHOWN } from '../session-chat/lib/drawn-window';

const turns = (from: number, to: number) =>
  Array.from({ length: to - from }, (_, index) => `t${from + index}`);

describe('the turns a long chat draws', () => {
  it('follows the end while nothing is held', () => {
    expect(firstDrawn(turns(0, TURNS_SHOWN + 5), null)).toBe(5);
    expect(firstDrawn(turns(0, 3), null)).toBe(0);
  });

  it('keeps the held turn first when turns land after it or a page lands before it', () => {
    // Regression: a turn arriving takes one off the top of what the reader is on.
    const held = heldTurn(turns(20, 100), 10);

    expect(firstDrawn(turns(20, 120), held)).toBe(10);
    expect(firstDrawn(turns(0, 100), held)).toBe(30);
  });

  it('holds the same distance from the end when a page renamed the held turn', () => {
    const held = heldTurn(['cut', 't1', 't2'], 0);

    expect(firstDrawn(['t-2', 't-1', 'whole', 't1', 't2'], held)).toBe(2);
  });
});
