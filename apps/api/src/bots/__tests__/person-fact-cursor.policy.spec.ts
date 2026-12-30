import { CursorCodec } from '@oppenheimer/backend-ddd';
import {
  decodePersonFactCursor,
  encodePersonFactCursor,
} from '../domain/memory/person-fact-cursor.policy';

/**
 * The cursor a walk of the facts about the caller hands back: it carries
 * `createdAt` as Postgres printed it, so the walk resumes at the microsecond;
 * anything else (another list's cursor, a forged one, a key that is no
 * instant) is a 400 before its key reaches a cast that would fail as a 500.
 * The walk across the bots is proven in `bots.integration.spec.ts`.
 */
const after = {
  key: '2026-10-03 08:00:00.0002+00',
  id: '0b6f4f0e-6a8f-4f3e-9a0d-2f1c3b4a5d6e',
};
const refused = { code: 'GENERIC.ARGUMENT_INVALID', httpStatus: 400 };

describe('the person facts cursor', () => {
  it('reads back the key Postgres printed and the id', () => {
    expect(decodePersonFactCursor(encodePersonFactCursor(after))).toEqual(after);
  });

  // What breaks this: a cursor of another list (the scheduled mail, a bot's
  // approvals) accepted here, paging this list from a stranger's key.
  it('refuses a cursor another list issued', () => {
    for (const text of [
      CursorCodec.encode({ s: 'scheduled', k: after.key, i: after.id }),
      CursorCodec.encode({ s: '*', k: after.key, i: after.id }),
    ]) {
      expect(() => decodePersonFactCursor(text)).toThrow(expect.objectContaining(refused));
    }
  });

  // What breaks this: a forged key that matches the printed shape but is no
  // instant reaching `CAST(... AS timestamptz)`, so the list answers 500.
  it('refuses a forged cursor, an impossible time included, as a 400', () => {
    for (const text of [
      'not-a-cursor',
      CursorCodec.encode({ s: 'person-facts', k: after.key, i: 'not-a-uuid' }),
      CursorCodec.encode({ s: 'person-facts', k: 'yesterday', i: after.id }),
      CursorCodec.encode({ s: 'person-facts', k: '2026-02-30 08:00:00+00', i: after.id }),
      CursorCodec.encode({ s: 'person-facts', k: '2026-10-03 08:00:00+25', i: after.id }),
    ]) {
      expect(() => decodePersonFactCursor(text)).toThrow(expect.objectContaining(refused));
    }
  });
});
