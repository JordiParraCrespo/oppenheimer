import { describe, expect, it } from 'vitest';
import { listOf, oneOf, parsedRecordOf, recordOf, textOf } from '../index.js';

/**
 * A body from outside is never what was promised for long. What breaks if this
 * regresses: a vendor's changed field throws in the middle of a webhook, or an
 * empty name is stored as one.
 */
describe('reading JSON from outside', () => {
  it('answers no fields for what is not an object', () => {
    expect(recordOf({ id: 1 })).toEqual({ id: 1 });
    for (const other of [null, undefined, 'text', 3, ['a']]) expect(recordOf(other)).toEqual({});
  });

  it('answers no items for what is not a list', () => {
    expect(listOf(['a', 2])).toEqual(['a', 2]);
    for (const other of [null, undefined, 'text', { length: 1 }]) expect(listOf(other)).toEqual([]);
  });

  it('answers a text only when there is something in it', () => {
    expect(textOf('a')).toBe('a');
    expect(textOf(' ')).toBe(' ');
    for (const other of ['', null, undefined, 3, ['a']]) expect(textOf(other)).toBeNull();
  });

  it('answers no fields for a page, a list or half an object', () => {
    expect(parsedRecordOf('{"error":"invalid_grant"}')).toEqual({ error: 'invalid_grant' });
    for (const text of ['', '<html>', '["a"]', '"a"', 'null', '{"a":']) {
      expect(parsedRecordOf(text)).toEqual({});
    }
  });

  it('answers a word only when it is one of those asked for', () => {
    expect(oneOf(['idle', 'working'], 'working')).toBe('working');
    for (const other of ['WORKING', '', null, 3])
      expect(oneOf(['idle', 'working'], other)).toBeNull();
  });
});
