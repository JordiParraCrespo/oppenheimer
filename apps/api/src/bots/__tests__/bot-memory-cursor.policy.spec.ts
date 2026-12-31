import { randomUUID } from 'node:crypto';
import { botMemoryCursors } from '../application/memory/bot-memory-cursor.policy';

const refused = { code: 'GENERIC.ARGUMENT_INVALID', httpStatus: 400 };

/** What breaks this: a cursor of one order read in the other, or a forged place that fails in Postgres as a 500. */
describe('botMemoryCursors', () => {
  it('takes back the place it gave, in its own order alone', () => {
    const after = { key: `1798727065.${'31'.repeat(150)}`, id: randomUUID() };
    const cursor = botMemoryCursors.placed.encode(after);
    expect(botMemoryCursors.placed.decode(cursor)).toEqual(after);
    expect(() => botMemoryCursors.newest.decode(cursor)).toThrow(expect.objectContaining(refused));
  });

  it.each(['NaN', '1e999999', '', '1.', '2026-12-31 10:00:00+00'])(
    'refuses %j as a place',
    (key) => {
      const forged = botMemoryCursors.placed.encode({ key, id: randomUUID() });
      expect(() => botMemoryCursors.placed.decode(forged)).toThrow(
        expect.objectContaining(refused),
      );
    },
  );
});
