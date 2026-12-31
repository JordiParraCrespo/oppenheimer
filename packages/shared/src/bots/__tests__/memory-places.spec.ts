import { describe, expect, it } from 'vitest';
import { linesInPlace, type MemoryPlacement } from '../memory-places.js';

/**
 * The API stores the order that the console shows after a save, both from here.
 * What breaks this: a line that jumps once the file is opened again.
 */
const lines = ['a', 'b', 'c'].map((id) => ({ id }));
const order = (...places: MemoryPlacement[]) =>
  linesInPlace([{ id: 'n' }, { id: 'm' }, ...lines], places)
    .map(({ id }) => id)
    .join('');

describe('linesInPlace', () => {
  it('puts each line under the one it names, or on top', () => {
    expect(order()).toBe('nmabc');
    expect(order({ id: 'n', after: 'a' })).toBe('manbc');
    expect(order({ id: 'c', after: null })).toBe('cnmab');
  });

  it('follows a line that is placed too, in whichever order they are named', () => {
    const [first, second] = [
      { id: 'n', after: 'b' },
      { id: 'm', after: 'n' },
    ];
    expect(order(first, second)).toBe('abnmc');
    expect(order(second, first)).toBe('abnmc');
  });

  it('keeps several under one line in the order they are named', () => {
    expect(order({ id: 'm', after: 'a' }, { id: 'n', after: 'a' })).toBe('amnbc');
  });

  it('leaves a line where it was when the one above it is gone', () => {
    expect(order({ id: 'c', after: 'gone' }, { id: 'n', after: 'c' })).toBe('mabcn');
    expect(order({ id: 'a', after: 'a' })).toBe('nmabc');
  });

  it('loses no line to a circle', () => {
    expect(order({ id: 'a', after: 'b' }, { id: 'b', after: 'a' })).toBe('abnmc');
  });
});
