import {
  CalendarEventEntity,
  GoogleCalendarConnectionEntity,
} from '@oppenheimer/frontend-consumer';
import { describe, expect, it } from 'vitest';
import { accentOf, accountRowState } from '../lib/google-accounts';
import { googleItems, toEntry } from '../screens/calendar/lib/calendar-items';

/**
 * A person's Google accounts on the month. What breaks if this regresses: an
 * account's events wear another's colour, a removed account's events still
 * draw, or a revoked account shows as connected.
 */
const work = new GoogleCalendarConnectionEntity(
  'c-work',
  'ana@work.example',
  'active',
  0,
  '2026-10-01T00:00:00Z',
);
const home = new GoogleCalendarConnectionEntity(
  'c-home',
  'ana@home.example',
  'active',
  3,
  '2026-10-02T00:00:00Z',
);

const event = (id: string, connectionId: string | null) =>
  new CalendarEventEntity(
    id,
    'google',
    id,
    '',
    '2026-10-05',
    false,
    '09:00',
    '10:00',
    true,
    null,
    connectionId,
  );

describe('googleItems', () => {
  it('colours each event by its account and names the account in the tooltip', () => {
    const [standup, dentist] = googleItems(
      [event('standup', 'c-work'), event('dentist', 'c-home')],
      [work, home],
    ).map(toEntry);
    expect(standup).toMatchObject({
      accent: 'chart-2',
      tip: 'standup · 09:00–10:00 · ana@work.example',
    });
    expect(dentist).toMatchObject({ accent: 'chart-1' });
  });

  it('leaves out the events of an account no longer listed', () => {
    const items = googleItems(
      [event('standup', 'c-work'), event('dentist', 'c-home'), event('stray', 'c-gone')],
      [work, home],
    );
    expect(items.map((item) => item.id)).toEqual(['standup', 'dentist']);
  });
});

describe('accounts', () => {
  // The first accounts must not wear personal events' blue (`chart-1`) or
  // tasks' violet (`chart-3`), or the sidebar's legend names one colour twice.
  it('gives each colour index its own accent, the first three apart from events and tasks', () => {
    expect([0, 1, 2, 3, 4].map(accentOf)).toEqual([
      'chart-2',
      'chart-4',
      'chart-5',
      'chart-1',
      'chart-3',
    ]);
  });

  it('reads revoked from the account or its last read, and a failed read apart from it', () => {
    const revoked = new GoogleCalendarConnectionEntity('c', 'a@b', 'revoked', 0, '');
    expect(accountRowState(revoked, undefined)).toBe('revoked');
    expect(accountRowState(work, 'revoked')).toBe('revoked');
    expect(accountRowState(work, 'error')).toBe('failed');
    expect(accountRowState(work, 'ok')).toBe('connected');
  });
});
