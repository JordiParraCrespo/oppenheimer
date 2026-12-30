import { expect, it } from 'vitest';
import { cellsOf } from '../terminal-cells';

// What breaks this: a long answer or command in one of these scripts counted for
// half its width, so one that a box cuts is taken for whole.
it('counts two cells for a wide character, and one for any other', () => {
  for (const wide of ['漢', 'か', '한', '！', '￥', '✅', '🚀'])
    expect(cellsOf(wide), wide).toBe(2);
  for (const narrow of ['a', 'é', '─', 'ñ']) expect(cellsOf(narrow), narrow).toBe(1);
});
