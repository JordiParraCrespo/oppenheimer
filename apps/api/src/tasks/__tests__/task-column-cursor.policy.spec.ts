import { CursorCodec } from '@oppenheimer/backend-ddd';
import { describe, expect, it } from 'vitest';
import {
  decodeTaskColumnCursor,
  decodeTaskListCursor,
  encodeTaskColumnCursor,
  encodeTaskListCursor,
} from '../domain/task-column-cursor.policy';
import { rankBetween } from '../domain/task-rank.policy';

/**
 * A board column is walked by its rank, the key a card holds in its column:
 * the cursor gives back the rank it was issued after, for that column only,
 * and refuses anything this API did not issue (a cursor naming another column
 * or a key no rank can be would page through nonsense).
 */
describe('the board column cursor', () => {
  const rank = rankBetween(rankBetween('', null), null);

  it('reads back the rank it was issued after', () => {
    expect(decodeTaskColumnCursor(encodeTaskColumnCursor('todo', rank), 'todo')).toBe(rank);
  });

  it('refuses a cursor issued for another column', () => {
    const issued = encodeTaskColumnCursor('todo', rank);
    expect(() => decodeTaskColumnCursor(issued, 'done')).toThrow(
      expect.objectContaining({ code: 'GENERIC.ARGUMENT_INVALID' }),
    );
  });

  it('refuses what this API did not issue', () => {
    for (const text of [
      'not-a-cursor',
      CursorCodec.encode({ s: 'todo', r: "x' OR 1=1" }),
      CursorCodec.encode({ s: 'todo', r: 'V0' }),
      CursorCodec.encode({ s: 'todo', r: 'V'.repeat(129) }),
      CursorCodec.encode({ s: 'later', r: rank }),
    ]) {
      expect(() => decodeTaskColumnCursor(text, 'todo')).toThrow(
        expect.objectContaining({ code: 'GENERIC.ARGUMENT_INVALID' }),
      );
    }
  });
});

/**
 * The task list is walked by column and rank: its cursor gives back both, and
 * a board column's cursor is not one of its (nor the other way round).
 */
describe('the task list cursor', () => {
  const rank = rankBetween('', null);

  it('reads back the column and rank it was issued after', () => {
    expect(decodeTaskListCursor(encodeTaskListCursor({ status: 'review', rank }))).toEqual({
      status: 'review',
      rank,
    });
  });

  it('refuses a column’s cursor and what this API did not issue', () => {
    for (const text of [
      encodeTaskColumnCursor('todo', rank),
      CursorCodec.encode({ t: 'later', r: rank }),
      CursorCodec.encode({ t: 'todo', r: "x' OR 1=1" }),
    ]) {
      expect(() => decodeTaskListCursor(text)).toThrow(
        expect.objectContaining({ code: 'GENERIC.ARGUMENT_INVALID' }),
      );
    }
    expect(() =>
      decodeTaskColumnCursor(encodeTaskListCursor({ status: 'todo', rank }), 'todo'),
    ).toThrow(expect.objectContaining({ code: 'GENERIC.ARGUMENT_INVALID' }));
  });
});
