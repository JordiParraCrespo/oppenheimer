import { describe, expect, it } from 'vitest';
import {
  decodeSessionListCursor,
  encodeSessionListCursor,
} from '../domain/session-list-cursor.policy';
import { WorkSessionResponseMapper } from '../dtos/work-session-response.mapper';

const mapper = new WorkSessionResponseMapper();
const ID = 'c9b5d3e1-2f30-4b4c-9d5e-6f708192a3b4';

describe('the session list cursor', () => {
  it('round-trips the key Postgres printed, to the microsecond', () => {
    const cursor = { sort: 'recent' as const, key: '2026-09-28 10:00:00.123456+00', id: ID };
    expect(decodeSessionListCursor(encodeSessionListCursor(cursor), 'recent')).toEqual(cursor);
  });

  it('reads, and writes byte for byte, a cursor the hand-written encoding issued', () => {
    // What the list issued before it moved onto `CursorCodec`: clients hold these.
    const issued =
      'eyJzIjoicmVjZW50IiwiayI6IjIwMjYtMDktMjggMTA6MDA6MDAuMTIzNDU2KzAwIiwiaSI6ImM5YjVkM2UxLTJmMzAtNGI0Yy05ZDVlLTZmNzA4MTkyYTNiNCJ9';
    const cursor = { sort: 'recent' as const, key: '2026-09-28 10:00:00.123456+00', id: ID };

    expect(decodeSessionListCursor(issued, 'recent')).toEqual(cursor);
    expect(encodeSessionListCursor(cursor)).toBe(issued);
  });

  it('refuses a cursor issued for another sort', () => {
    const text = encodeSessionListCursor({ sort: 'name', key: 'bold otter', id: ID });
    // The message names both sorts, though a name is no instant either.
    expect(() => decodeSessionListCursor(text, 'recent')).toThrow(
      '`cursor` was issued for sort `name`; this request asks for sort `recent`',
    );
    expect(() => decodeSessionListCursor(text, 'recent')).toThrow(
      expect.objectContaining({ code: 'GENERIC.ARGUMENT_INVALID' }),
    );
  });

  // What breaks this: an instant sort decoded without its key check hands
  // these to Postgres's cast, and the route answers a 500.
  it.each([
    'yesterday',
    '',
    'infinity',
    '2026-02-31 10:00:00+00',
    '2026-09-28 25:00:00+00',
    '2026-09-28T10:00:00.123Z',
  ])('refuses the key %j, no instant Postgres printed, in both sorts by time', (key) => {
    for (const sort of ['recent', 'oldest'] as const) {
      const forged = encodeSessionListCursor({ sort, key, id: ID });
      expect(() => decodeSessionListCursor(forged, sort)).toThrow(
        expect.objectContaining({ code: 'GENERIC.ARGUMENT_INVALID' }),
      );
    }
  });

  it('keeps any text as a key in the sort by name', () => {
    for (const key of ['bold otter', '2026-02-31 10:00:00+00', '']) {
      const cursor = { sort: 'name' as const, key, id: ID };
      expect(decodeSessionListCursor(encodeSessionListCursor(cursor), 'name')).toEqual(cursor);
    }
  });

  it('refuses anything it did not issue', () => {
    for (const text of [
      'not base64 json',
      Buffer.from('{"s":"recent","k":1,"i":"x"}').toString('base64url'),
      Buffer.from(`{"s":"sideways","k":"a","i":"${ID}"}`).toString('base64url'),
      Buffer.from('"recent"').toString('base64url'),
    ]) {
      expect(() => decodeSessionListCursor(text, 'recent')).toThrow(
        expect.objectContaining({ code: 'GENERIC.ARGUMENT_INVALID' }),
      );
    }
  });

  it('answers the counts in page mode only, and the next cursor in both', () => {
    const next = { sort: 'recent' as const, key: 'k', id: ID };
    expect(
      mapper.toPageResponse([], {
        data: [],
        limit: 20,
        total: 41,
        page: 1,
        nextCursor: next,
      }).meta,
    ).toEqual({
      limit: 20,
      total: 41,
      page: 1,
      totalPages: 3,
      nextCursor: encodeSessionListCursor(next),
    });
    expect(mapper.toPageResponse([], { data: [], limit: 20, nextCursor: null }).meta).toEqual({
      limit: 20,
      nextCursor: null,
    });
  });
});
