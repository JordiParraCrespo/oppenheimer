import { placedLinesOf } from '../domain/memory/memory-place.policy';

/** The gap each placed line goes in. What breaks this: two lines of one gap given one place, or an end of the document taken for a gap. */
const lines = ['n', 'm', 'a', 'b'].map((id) => ({ id }));

describe('placedLinesOf', () => {
  it('shares a gap between the lines that go in it', () => {
    expect(
      placedLinesOf(lines, [
        { id: 'n', after: 'a' },
        { id: 'm', after: 'n' },
      ]),
    ).toEqual([
      { id: 'n', above: 'a', below: 'b', nth: 1, count: 2 },
      { id: 'm', above: 'a', below: 'b', nth: 2, count: 2 },
    ]);
  });

  it('has nothing above the first line, nor below the last', () => {
    expect(
      placedLinesOf(lines, [
        { id: 'b', after: null },
        { id: 'n', after: 'a' },
      ]),
    ).toEqual([
      { id: 'b', above: null, below: 'm', nth: 1, count: 1 },
      { id: 'n', above: 'a', below: null, nth: 1, count: 1 },
    ]);
  });

  it('leaves alone a line whose place is not there', () => {
    expect(placedLinesOf(lines, [{ id: 'b', after: 'gone' }])).toEqual([]);
  });
});
