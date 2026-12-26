import { describe, expect, it } from 'vitest';
import { decodeTimelineCursor, encodeTimelineCursor } from '../domain/host-timeline-cursor.policy';

const wire = (text: string) => Buffer.from(text).toString('base64url');

/**
 * Tokens the timeline issued before the codec left `HostMapper`, byte for
 * byte. A client may hold any of them: a change to the encoding that breaks
 * one sends that client back to the first page, or past entries it never read.
 */
const ISSUED = [
  {
    occurredAt: '2026-09-26T10:00:00.000Z',
    id: '42',
    token: 'MjAyNi0wOS0yNlQxMDowMDowMC4wMDBafDQy',
  },
  { occurredAt: '2026-09-26T10:00:00.123Z', id: '9', token: 'MjAyNi0wOS0yNlQxMDowMDowMC4xMjNafDk' },
  {
    occurredAt: '2026-09-26T10:00:00.123Z',
    id: '10',
    token: 'MjAyNi0wOS0yNlQxMDowMDowMC4xMjNafDEw',
  },
  {
    occurredAt: '2026-01-01T00:00:00.000Z',
    id: '9223372036854775807',
    token: 'MjAyNi0wMS0wMVQwMDowMDowMC4wMDBafDkyMjMzNzIwMzY4NTQ3NzU4MDc',
  },
] as const;

describe('host timeline cursor', () => {
  it.each(ISSUED)('issues the same token as before for $occurredAt / $id', (fixture) => {
    const cursor = { occurredAt: new Date(fixture.occurredAt), id: fixture.id };
    expect(encodeTimelineCursor(cursor)).toBe(fixture.token);
  });

  it.each(ISSUED)('reads back a token it issued for $occurredAt / $id', (fixture) => {
    expect(decodeTimelineCursor(fixture.token)).toEqual({
      occurredAt: new Date(fixture.occurredAt),
      id: fixture.id,
    });
  });

  it('keeps entries that share an instant apart by their id, as text', () => {
    const at = new Date('2026-09-26T10:00:00.123Z');
    const nine = decodeTimelineCursor(encodeTimelineCursor({ occurredAt: at, id: '9' }) ?? '');
    const ten = decodeTimelineCursor(encodeTimelineCursor({ occurredAt: at, id: '10' }) ?? '');
    expect(nine).toEqual({ occurredAt: at, id: '9' });
    expect(ten).toEqual({ occurredAt: at, id: '10' });
  });

  it('issues no token at the end of the timeline', () => {
    expect(encodeTimelineCursor(null)).toBeNull();
  });

  it.each([
    ['no cursor', undefined],
    ['an empty cursor', ''],
    ['not base64url of a cursor', 'not-a-cursor'],
    ['an empty id', wire('2026-09-26T10:00:00.000Z|')],
    ['a negative id', wire('2026-09-26T10:00:00.000Z|-1')],
    ['an id past 19 digits', wire('2026-09-26T10:00:00.000Z|12345678901234567890')],
    ['an instant that is not a date', wire('nope|42')],
    ['another list’s JSON cursor', wire('{"s":"x","k":"2026-09-26T10:00:00.000Z","i":"42"}')],
  ])('reads %s as the first page', (_, raw) => {
    expect(decodeTimelineCursor(raw)).toBeNull();
  });

  it.each([
    [
      'a trailing part, ignored',
      wire('2026-09-26T10:00:00.000Z|42|extra'),
      { occurredAt: new Date('2026-09-26T10:00:00.000Z'), id: '42' },
    ],
    [
      'a date without a time',
      wire('2026-09-26|7'),
      { occurredAt: new Date('2026-09-26T00:00:00.000Z'), id: '7' },
    ],
    [
      'padded base64',
      Buffer.from('2026-09-26T10:00:00.000Z|42').toString('base64'),
      { occurredAt: new Date('2026-09-26T10:00:00.000Z'), id: '42' },
    ],
  ])('keeps the lenient reading of %s', (_, raw, cursor) => {
    expect(decodeTimelineCursor(raw)).toEqual(cursor);
  });
});
