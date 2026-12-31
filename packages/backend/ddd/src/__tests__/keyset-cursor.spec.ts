import { describe, expect, it } from 'vitest';
import { ArgumentInvalidException } from '../exceptions';
import { CursorCodec } from '../paging/cursor-codec';
import { isPrintedTimestamptz } from '../paging/keyset';
import { keysetCursorOf, listCursorOf } from '../paging/keyset-cursor';

/**
 * A list's keyset cursor is bound to the scope it was issued for (a sort, a
 * status). What breaks without these checks: a cursor from one sort compared
 * against another's keys pages through nonsense, and an id Postgres cannot
 * cast as a uuid turns a bad request into a 500.
 */
const cursor = keysetCursorOf(['recent', 'name'] as const, 'sort');
const ID = 'c9b5d3e1-2f30-4b4c-9d5e-6f708192a3b4';
const after = { key: '2026-09-28 10:00:00.123456+00', id: ID };

function refusal(run: () => unknown): ArgumentInvalidException {
  try {
    run();
  } catch (error) {
    if (error instanceof ArgumentInvalidException) return error;
    throw error;
  }
  throw new Error('expected a refusal');
}

describe('keysetCursorOf', () => {
  it('reads back the key Postgres printed and the id, for the scope it was issued for', () => {
    expect(cursor.decode(cursor.encode('recent', after), 'recent')).toEqual(after);
  });

  it('writes the codec’s `{ s, k, i }`, so cursors clients hold keep reading', () => {
    expect(cursor.encode('recent', after)).toBe(
      CursorCodec.encode({ s: 'recent', k: after.key, i: ID }),
    );
  });

  it('refuses a cursor issued for another scope, naming both', () => {
    const issued = cursor.encode('name', { key: 'bold otter', id: ID });

    expect(refusal(() => cursor.decode(issued, 'recent')).message).toBe(
      '`cursor` was issued for sort `name`; this request asks for sort `recent`',
    );
  });

  it('refuses what it did not issue: not the codec’s, a scope outside the list, an id not a uuid', () => {
    for (const text of [
      'not-a-cursor',
      CursorCodec.encode({ s: 'sideways', k: after.key, i: ID }),
      CursorCodec.encode({ s: 'recent', k: after.key, i: 'not-a-uuid' }),
      CursorCodec.encode({ s: 'recent', k: after.key }),
    ]) {
      expect(refusal(() => cursor.decode(text, 'recent')).message).toBe(
        '`cursor` is not a cursor this list issued for this sort',
      );
    }
  });

  it('refuses a key its list cannot cast, when the list says what a key is', () => {
    const byInstant = keysetCursorOf(['pending', '*'] as const, 'status', {
      key: isPrintedTimestamptz,
    });
    expect(byInstant.decode(byInstant.encode('*', after), '*')).toEqual(after);
    for (const key of ['yesterday', '2026-02-31 10:00:00+00']) {
      expect(
        refusal(() => byInstant.decode(byInstant.encode('pending', { key, id: ID }), 'pending'))
          .message,
      ).toBe('`cursor` is not a cursor this list issued for this status');
    }
  });

  // Regression: a NUL in a text key reaches the query, and Postgres answers with an error, a 500.
  it('refuses a key with a NUL, also for a list that names no check', () => {
    const byName = keysetCursorOf(['*'] as const, 'status');
    const cursor = byName.encode('*', { key: 'a\0b', id: ID });
    expect(refusal(() => byName.decode(cursor, '*')).message).toBe(
      '`cursor` is not a cursor this list issued for this status',
    );
  });
});

describe('listCursorOf', () => {
  // What breaks this: two unscoped lists sharing a key shape (the scheduled
  // mail and the facts about you, both keyed by an instant) accept each
  // other's cursors, and one pages from a stranger's key.
  it('reads back its own cursor and refuses one another list issued', () => {
    const scheduled = listCursorOf('scheduled', { key: isPrintedTimestamptz });
    const facts = listCursorOf('person-facts', { key: isPrintedTimestamptz });
    expect(scheduled.decode(scheduled.encode(after))).toEqual(after);
    expect(refusal(() => facts.decode(scheduled.encode(after))).message).toBe(
      '`cursor` is not a cursor this list issued for this list',
    );
  });
});
