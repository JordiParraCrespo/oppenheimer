import { expect, it } from 'vitest';
import { fitsItsPane, nearsTop } from '../lib/earlier-turns';

// What breaks this: a phone that never asks for the turns before the tail it
// was sent, so a long chat seems to begin forty turns ago, or one that asks for
// them all while the reader is at the end.
it('asks for earlier turns within two panes of the top, and not before', () => {
  expect(nearsTop(0, 600)).toBe(true);
  expect(nearsTop(1199, 600)).toBe(true);
  expect(nearsTop(1200, 600)).toBe(false);
});

it('asks at once for a chat too short to scroll, once both heights are known', () => {
  expect(fitsItsPane(600, 600)).toBe(true);
  expect(fitsItsPane(601, 600)).toBe(false);
  expect(fitsItsPane(300, 0)).toBe(false);
  expect(fitsItsPane(0, 600)).toBe(false);
});
