import { CursorCodec } from '@oppenheimer/backend-ddd';
import {
  decodeBotRevisionCursor,
  encodeBotRevisionCursor,
} from '../domain/documents/bot-revision-cursor.policy';

const INVALID = expect.objectContaining({ code: 'GENERIC.ARGUMENT_INVALID' });

/**
 * The cursor a walk down a document's revisions hands back: the number to
 * read below, refused for the other document and when it is not one this API
 * issued, before it reaches the integer column as a number it cannot hold.
 */
describe("a bot document's revisions cursor", () => {
  it('reads back the revision it was issued after', () => {
    expect(decodeBotRevisionCursor(encodeBotRevisionCursor('soul', 51), 'soul')).toBe(51);
  });

  it('refuses a cursor issued for the other document', () => {
    expect(() =>
      decodeBotRevisionCursor(encodeBotRevisionCursor('soul', 51), 'instructions'),
    ).toThrow(INVALID);
  });

  it('refuses what this API did not issue', () => {
    for (const text of [
      'not-a-cursor',
      CursorCodec.encode({ n: 'soul', r: '0' }),
      CursorCodec.encode({ n: 'soul', r: '-3' }),
      CursorCodec.encode({ n: 'soul', r: '1.5' }),
      CursorCodec.encode({ n: 'soul', r: String(2 ** 40) }),
      CursorCodec.encode({ n: 'memory', r: '4' }),
    ]) {
      expect(() => decodeBotRevisionCursor(text, 'soul')).toThrow(INVALID);
    }
  });
});
