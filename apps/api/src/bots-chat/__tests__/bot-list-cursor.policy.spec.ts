import { ArgumentInvalidException, CursorCodec } from '@oppenheimer/backend-ddd';
import {
  botApprovalListCursor,
  botFollowUpListCursor,
} from '../domain/messages/bot-list-cursor.policy';

/**
 * The cursor a walk of a bot's approvals or follow-ups hands back: it carries
 * `createdAt` as Postgres printed it, so the walk resumes at the microsecond;
 * it is refused for another status than the one it was issued for, by the
 * other list, and when it is not one this API issued, before its key reaches
 * a cast that would fail as a 500.
 */
const after = {
  key: '2026-11-01 10:00:00.123456+00',
  id: '0b6f4f0e-6a8f-4f3e-9a0d-2f1c3b4a5d6e',
};

describe("a bot's list cursor", () => {
  it('reads back the key Postgres printed and the id, for a status and for every status', () => {
    const cursor = botApprovalListCursor;
    expect(cursor.decode(cursor.encode('pending', after), 'pending')).toEqual(after);
    expect(cursor.decode(cursor.encode(undefined, after), undefined)).toEqual(after);
  });

  it('refuses a cursor issued for another status, or for every status when one is asked', () => {
    const cursor = botFollowUpListCursor;
    const active = cursor.encode('active', after);
    expect(() => cursor.decode(active, 'completed')).toThrow(ArgumentInvalidException);
    expect(() => cursor.decode(active, undefined)).toThrow(ArgumentInvalidException);
    const every = cursor.encode(undefined, after);
    expect(() => cursor.decode(every, 'active')).toThrow(ArgumentInvalidException);
  });

  it('refuses what this API did not issue, a key Postgres could not cast included', () => {
    for (const text of [
      'not-a-cursor',
      CursorCodec.encode({ s: 'pending', k: after.key, i: 'not-a-uuid' }),
      CursorCodec.encode({ s: 'pending', k: 'yesterday', i: after.id }),
      CursorCodec.encode({ s: 'pending', k: '2026-02-31 10:00:00+00', i: after.id }),
      botFollowUpListCursor.encode('active', after),
    ]) {
      expect(() => botApprovalListCursor.decode(text, 'pending')).toThrow(ArgumentInvalidException);
    }
  });
});
