import { ArgumentInvalidException, CursorCodec } from '@oppenheimer/backend-ddd';
import {
  decodeInboxReportCursor,
  encodeInboxReportCursor,
} from '../domain/inbox-report-cursor.policy';

/**
 * The cursor a walk of the reports hands back: it carries `createdAt` as
 * Postgres printed it, so the walk resumes at the microsecond, and it is
 * refused for another status or when it is not one this API issued.
 */
const after = {
  key: '2026-11-01 10:00:00.123456+00',
  id: '0b6f4f0e-6a8f-4f3e-9a0d-2f1c3b4a5d6e',
};

describe('the Inbox reports cursor', () => {
  it('reads back the key Postgres printed and the id, microseconds included', () => {
    expect(decodeInboxReportCursor(encodeInboxReportCursor('open', after), 'open')).toEqual(after);
  });

  it('refuses a cursor issued for the other status', () => {
    const issued = encodeInboxReportCursor('open', after);
    expect(() => decodeInboxReportCursor(issued, 'answered')).toThrow(ArgumentInvalidException);
  });

  it('refuses what this API did not issue', () => {
    for (const text of [
      'not-a-cursor',
      CursorCodec.encode({ s: 'open', k: after.key, i: 'not-a-uuid' }),
      CursorCodec.encode({ s: 'closed', k: after.key, i: after.id }),
    ]) {
      expect(() => decodeInboxReportCursor(text, 'open')).toThrow(ArgumentInvalidException);
    }
  });
});
