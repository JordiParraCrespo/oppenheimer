import { ArgumentInvalidException, CursorCodec } from '@oppenheimer/backend-ddd';
import { BOT_APPROVAL_STATUSES, BOT_FOLLOW_UP_STATUSES } from '@oppenheimer/shared';
import { decodeBotListCursor, encodeBotListCursor } from '../domain/bot-list-cursor.policy';

/**
 * The cursor a walk of a bot's approvals or follow-ups hands back: it carries
 * `createdAt` as Postgres printed it, so the walk resumes at the microsecond;
 * it is refused for another status than the one it was issued for, and when
 * it is not one this API issued, before its key reaches a cast that would fail
 * as a 500.
 */
const after = {
  key: '2026-11-01 10:00:00.123456+00',
  id: '0b6f4f0e-6a8f-4f3e-9a0d-2f1c3b4a5d6e',
};

describe("a bot's list cursor", () => {
  it('reads back the key Postgres printed and the id, for a status and for every status', () => {
    expect(
      decodeBotListCursor(encodeBotListCursor('pending', after), 'pending', BOT_APPROVAL_STATUSES),
    ).toEqual(after);
    expect(
      decodeBotListCursor(encodeBotListCursor(undefined, after), undefined, BOT_APPROVAL_STATUSES),
    ).toEqual(after);
  });

  it('refuses a cursor issued for another status, or for every status when one is asked', () => {
    const active = encodeBotListCursor('active', after);
    expect(() => decodeBotListCursor(active, 'completed', BOT_FOLLOW_UP_STATUSES)).toThrow(
      ArgumentInvalidException,
    );
    expect(() => decodeBotListCursor(active, undefined, BOT_FOLLOW_UP_STATUSES)).toThrow(
      ArgumentInvalidException,
    );
    const every = encodeBotListCursor(undefined, after);
    expect(() => decodeBotListCursor(every, 'active', BOT_FOLLOW_UP_STATUSES)).toThrow(
      ArgumentInvalidException,
    );
  });

  it('refuses what this API did not issue, a key Postgres could not cast included', () => {
    for (const text of [
      'not-a-cursor',
      CursorCodec.encode({ s: 'pending', k: after.key, i: 'not-a-uuid' }),
      CursorCodec.encode({ s: 'pending', k: 'yesterday', i: after.id }),
      CursorCodec.encode({ s: 'active', k: after.key, i: after.id }),
    ]) {
      expect(() => decodeBotListCursor(text, 'pending', BOT_APPROVAL_STATUSES)).toThrow(
        ArgumentInvalidException,
      );
    }
  });
});
