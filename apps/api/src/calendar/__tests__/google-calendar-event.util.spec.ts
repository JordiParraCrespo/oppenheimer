import { describe, expect, it } from 'vitest';
import {
  accountOfIdToken,
  googleEventsToProvider,
} from '../infrastructure/google-calendar-event.util';

/**
 * Google's events as the month view draws them. What breaks if this regresses:
 * a cancelled meeting still shows, a holiday spanning a week shows on its first
 * day only, an evening event that runs past midnight is drawn ending before
 * it starts, or a meeting loses its join link (or offers one that is not
 * `https:`).
 */
describe('googleEventsToProvider', () => {
  const range = { from: '2026-10-01', to: '2026-10-31' };

  it('draws a timed event on its day in the zone Google answered in, and drops cancelled ones', () => {
    const events = googleEventsToProvider(
      {
        items: [
          {
            id: 'a',
            summary: 'Design review',
            start: { dateTime: '2026-10-05T15:00:00+02:00' },
            end: { dateTime: '2026-10-05T16:00:00+02:00' },
            htmlLink: 'https://calendar.google.com/a',
          },
          { id: 'b', status: 'cancelled', start: { dateTime: '2026-10-06T10:00:00+02:00' } },
        ],
      },
      range,
    );
    expect(events).toEqual([
      {
        id: 'a',
        title: 'Design review',
        date: '2026-10-05',
        allDay: false,
        startTime: '15:00',
        endTime: '16:00',
        busy: true,
        url: 'https://calendar.google.com/a',
        meetingUrl: null,
        dedupeKey: 'a|2026-10-05T13:00:00.000Z',
      },
    ]);
  });

  it('splits an all-day event across its days, inside the range only, and keeps free time free', () => {
    const events = googleEventsToProvider(
      {
        items: [
          {
            id: 'trip',
            summary: 'Lisbon',
            transparency: 'transparent',
            start: { date: '2026-09-30' },
            end: { date: '2026-10-03' },
          },
        ],
      },
      range,
    );
    expect(events.map((e) => [e.id, e.date, e.allDay, e.busy])).toEqual([
      ['trip:2026-10-01', '2026-10-01', true, false],
      ['trip:2026-10-02', '2026-10-02', true, false],
    ]);
  });

  /**
   * Days are walked only where the event and the asked range overlap. What
   * breaks if this regresses: an all-day event spanning years (a "Sabbatical"
   * or a calendar's "Working from home" with no real end) costs one step per
   * day of its life on every week's read, seconds for one event.
   */
  describe('an all-day event, bounded by the range asked for', () => {
    const week = { from: '2026-10-05', to: '2026-10-11' };
    const allDay = (id: string, start: string, end?: string) => ({
      id,
      start: { date: start },
      ...(end ? { end: { date: end } } : {}),
    });
    const days = (items: object[], range: { from: string; to: string }) =>
      googleEventsToProvider({ items }, range).map((e) => [e.id, e.date]);

    it('draws a centuries-long event on the week only, without walking its other days', () => {
      const started = performance.now();
      const events = days([allDay('forever', '1000-01-01', '9999-12-31')], week);
      const elapsed = performance.now() - started;
      expect(events).toEqual([
        ['forever:2026-10-05', '2026-10-05'],
        ['forever:2026-10-06', '2026-10-06'],
        ['forever:2026-10-07', '2026-10-07'],
        ['forever:2026-10-08', '2026-10-08'],
        ['forever:2026-10-09', '2026-10-09'],
        ['forever:2026-10-10', '2026-10-10'],
        ['forever:2026-10-11', '2026-10-11'],
      ]);
      expect(elapsed).toBeLessThan(100);
    });

    it('keeps the event’s end exclusive and both ends of the range inclusive', () => {
      expect(
        days(
          [
            allDay('ends-on-first-day', '2026-09-28', '2026-10-05'),
            allDay('one-day-at-start', '2026-10-05', '2026-10-06'),
            allDay('one-day-at-end', '2026-10-11', '2026-10-12'),
            allDay('starts-after', '2026-10-12', '2026-10-20'),
            allDay('no-end', '2026-10-08'),
          ],
          week,
        ),
      ).toEqual([
        ['one-day-at-start:2026-10-05', '2026-10-05'],
        ['one-day-at-end:2026-10-11', '2026-10-11'],
        ['no-end:2026-10-08', '2026-10-08'],
      ]);
    });

    it('walks across a leap day, and a range of one day draws that day', () => {
      const leapWeek = { from: '2028-02-27', to: '2028-03-01' };
      expect(days([allDay('leap', '2020-01-01', '2030-01-01')], leapWeek)).toEqual([
        ['leap:2028-02-27', '2028-02-27'],
        ['leap:2028-02-28', '2028-02-28'],
        ['leap:2028-02-29', '2028-02-29'],
        ['leap:2028-03-01', '2028-03-01'],
      ]);
      expect(
        days([allDay('leap', '2020-01-01', '2030-01-01')], {
          from: '2028-02-29',
          to: '2028-02-29',
        }),
      ).toEqual([['leap:2028-02-29', '2028-02-29']]);
    });

    it('reads a date as the calendar day it names, whatever zone the range was asked in', () => {
      // Google writes an all-day event as dates with no zone; the range is the
      // caller's local days. The year's last day and the next one's first are
      // two days, both drawn.
      expect(
        days([allDay('new-year', '2026-12-31', '2027-01-02')], {
          from: '2026-12-31',
          to: '2027-01-01',
        }),
      ).toEqual([
        ['new-year:2026-12-31', '2026-12-31'],
        ['new-year:2027-01-01', '2027-01-01'],
      ]);
    });

    it('gives each day of a recurring all-day instance the same id whichever range asked', () => {
      const instance = {
        ...allDay('offsite_20261005', '2026-10-05', '2026-10-08'),
        iCalUID: 'offsite@acme',
        originalStartTime: { date: '2026-10-05' },
      };
      const asked = (range: { from: string; to: string }) =>
        googleEventsToProvider({ items: [instance] }, range).map((e) => [e.id, e.dedupeKey]);
      const wholeMonth = asked(range);
      expect(wholeMonth).toEqual([
        ['offsite_20261005:2026-10-05', 'offsite@acme|2026-10-05|2026-10-05'],
        ['offsite_20261005:2026-10-06', 'offsite@acme|2026-10-05|2026-10-06'],
        ['offsite_20261005:2026-10-07', 'offsite@acme|2026-10-05|2026-10-07'],
      ]);
      expect(asked({ from: '2026-10-06', to: '2026-10-06' })).toEqual([wholeMonth[1]]);
    });
  });

  it('draws a timed event on the local day of its offset, either side of midnight UTC', () => {
    const [tokyo, honolulu] = googleEventsToProvider(
      {
        items: [
          {
            id: 'tokyo',
            start: { dateTime: '2026-10-01T08:00:00+09:00' },
            end: { dateTime: '2026-10-01T09:00:00+09:00' },
          },
          {
            id: 'honolulu',
            start: { dateTime: '2026-10-31T20:00:00-10:00' },
            end: { dateTime: '2026-10-31T21:00:00-10:00' },
          },
        ],
      },
      range,
    );
    expect([tokyo.date, honolulu.date]).toEqual(['2026-10-01', '2026-10-31']);
  });

  it('ends an event that runs past midnight at the end of its first day', () => {
    const [late] = googleEventsToProvider(
      {
        items: [
          {
            id: 'late',
            start: { dateTime: '2026-10-09T22:00:00+02:00' },
            end: { dateTime: '2026-10-10T01:00:00+02:00' },
          },
        ],
      },
      range,
    );
    expect([late.startTime, late.endTime, late.title]).toEqual(['22:00', '23:59', '']);
  });

  it('finds where to join: Meet first, then an add-on’s video link, then a location that is an https address', () => {
    const at = { start: { dateTime: '2026-10-05T09:00:00Z' } };
    const events = googleEventsToProvider(
      {
        items: [
          {
            id: 'meet',
            ...at,
            hangoutLink: 'https://meet.google.com/abc-defg-hij',
            conferenceData: {
              entryPoints: [{ entryPointType: 'video', uri: 'https://zoom.us/j/1' }],
            },
          },
          {
            id: 'zoom',
            ...at,
            conferenceData: {
              entryPoints: [
                { entryPointType: 'phone', uri: 'tel:+34-900' },
                { entryPointType: 'video', uri: 'https://zoom.us/j/2' },
              ],
            },
          },
          { id: 'pasted', ...at, location: ' https://teams.microsoft.com/l/meetup/3 ' },
          { id: 'relative-looking', ...at, location: 'https:zoom.us/j/5' },
          { id: 'room', ...at, location: 'Room 4' },
          { id: 'prose', ...at, location: 'https://example.com/call or Room 4' },
          { id: 'unsafe', ...at, hangoutLink: 'javascript:alert(1)', location: 'http://x.test' },
        ],
      },
      range,
    );
    expect(events.map((e) => [e.id, e.meetingUrl])).toEqual([
      ['meet', 'https://meet.google.com/abc-defg-hij'],
      ['zoom', 'https://zoom.us/j/2'],
      ['pasted', 'https://teams.microsoft.com/l/meetup/3'],
      ['relative-looking', 'https://zoom.us/j/5'],
      ['room', null],
      ['prose', null],
      ['unsafe', null],
    ]);
  });

  it('finds a Zoom, Teams or Webex join link written in the location or the description, and nothing else', () => {
    const at = { start: { dateTime: '2026-10-05T09:00:00Z' } };
    const events = googleEventsToProvider(
      {
        items: [
          {
            id: 'zoom-location',
            ...at,
            location: 'Zoom: https://acme.zoom.us/j/123?pwd=x (or Room 4)',
          },
          {
            id: 'zoom-html',
            ...at,
            description:
              'Join: <a href="https://us02web.zoom.us/j/456?pwd=a&amp;from=addon">https://us02web.zoom.us/j/456</a>.',
          },
          {
            id: 'teams',
            ...at,
            description:
              'Agenda https://docs.example.com/x then https://teams.microsoft.com/l/meetup-join/7.',
          },
          { id: 'webex', ...at, location: 'https://acme.webex.com/meet/ana, floor 2' },
          {
            id: 'location-first',
            ...at,
            location: 'Call https://acme.zoom.us/j/1',
            description: 'https://acme.zoom.us/j/2',
          },
          {
            id: 'not-a-meeting',
            ...at,
            description: 'Get the app https://zoom.us/download and https://example.com/j/1',
          },
          { id: 'http', ...at, description: 'http://acme.zoom.us/j/9' },
        ],
      },
      range,
    );
    expect(events.map((e) => [e.id, e.meetingUrl])).toEqual([
      ['zoom-location', 'https://acme.zoom.us/j/123?pwd=x'],
      ['zoom-html', 'https://us02web.zoom.us/j/456?pwd=a&from=addon'],
      ['teams', 'https://teams.microsoft.com/l/meetup-join/7'],
      ['webex', 'https://acme.webex.com/meet/ana'],
      ['location-first', 'https://acme.zoom.us/j/1'],
      ['not-a-meeting', null],
      ['http', null],
    ]);
  });

  it('keys two accounts’ copies of one meeting the same, whatever offset each answered in', () => {
    const copy = (id: string, start: string) =>
      googleEventsToProvider(
        {
          items: [
            { id, iCalUID: 'standup@acme', start: { dateTime: start }, end: { dateTime: start } },
          ],
        },
        range,
      )[0];
    expect(copy('a1', '2026-10-05T09:00:00+02:00').dedupeKey).toBe(
      copy('b7', '2026-10-05T07:00:00Z').dedupeKey,
    );
  });

  it('keys each instance of a recurring meeting by its own occurrence, a moved one by where it was', () => {
    const [monday, tuesday, moved] = googleEventsToProvider(
      {
        items: [
          {
            id: 'weekly_20261005',
            iCalUID: 'weekly@acme',
            originalStartTime: { dateTime: '2026-10-05T09:00:00Z' },
            start: { dateTime: '2026-10-05T09:00:00Z' },
          },
          {
            id: 'weekly_20261012',
            iCalUID: 'weekly@acme',
            originalStartTime: { dateTime: '2026-10-12T09:00:00Z' },
            start: { dateTime: '2026-10-12T09:00:00Z' },
          },
          {
            id: 'weekly_20261019',
            iCalUID: 'weekly@acme',
            originalStartTime: { dateTime: '2026-10-19T09:00:00Z' },
            start: { dateTime: '2026-10-20T11:00:00Z' },
          },
        ],
      },
      range,
    );
    expect(new Set([monday.dedupeKey, tuesday.dedupeKey, moved.dedupeKey]).size).toBe(3);
    expect(moved.dedupeKey).toBe('weekly@acme|2026-10-19T09:00:00.000Z');
  });
});

/**
 * The account a token response is for. What breaks if this regresses: a grant
 * is stored without the `sub` that tells one account from another, or one
 * without an address is accepted.
 */
describe('accountOfIdToken', () => {
  const token = (claims: object) =>
    `header.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.signature`;

  it('reads the subject and the address', () => {
    expect(accountOfIdToken(token({ sub: '1098', email: 'ana@example.com' }))).toEqual({
      subject: '1098',
      email: 'ana@example.com',
    });
  });

  it('is nothing without a token, a subject or an address', () => {
    expect(accountOfIdToken(undefined)).toBeNull();
    expect(accountOfIdToken('not-a-jwt')).toBeNull();
    expect(accountOfIdToken(token({ email: 'ana@example.com' }))).toBeNull();
    expect(accountOfIdToken(token({ sub: '1098' }))).toBeNull();
  });
});
