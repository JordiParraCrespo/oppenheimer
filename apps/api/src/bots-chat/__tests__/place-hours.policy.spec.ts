import {
  addDays,
  hoursOn,
  isAlwaysOpen,
  isLocalDate,
  type PlaceHours,
  placeToday,
} from '../domain/places/place-hours.policy';

/**
 * Which hours hold on a local date. What breaks it: a holiday answered with
 * the usual weekday's hours (the dated schedule ignored), a date past the
 * seven dated days given as if its special hours were known, a period that
 * runs past midnight read as closing the same day, or "today" taken in the
 * server's zone instead of the place's.
 */
const at = (day: number, hour: number, minute = 0, date: string | null = null) => ({
  day,
  hour,
  minute,
  date,
});

/** Monday to Saturday 09:00–21:00, Sunday closed. */
const regular: PlaceHours = {
  periods: [1, 2, 3, 4, 5, 6].map((day) => ({ open: at(day, 9), close: at(day, 21) })),
  weekdayDescriptions: [],
  specialDays: [],
};

/** The week from Monday 2026-12-07, with Tuesday the 8th a holiday open 10:00–14:00. */
const current: PlaceHours = {
  periods: [
    { open: at(1, 9, 0, '2026-12-07'), close: at(1, 21, 0, '2026-12-07') },
    { open: at(2, 10, 0, '2026-12-08'), close: at(2, 14, 0, '2026-12-08') },
    { open: at(3, 9, 0, '2026-12-09'), close: at(3, 21, 0, '2026-12-09') },
  ],
  weekdayDescriptions: [],
  specialDays: ['2026-12-08'],
};

describe('hoursOn', () => {
  it('gives a special day its own hours from the dated schedule, not the usual weekday’s', () => {
    const day = hoursOn({ regular, current }, '2026-12-08', '2026-12-07');
    expect(day).toMatchObject({ basis: 'current', special: true, weekday: 2 });
    expect(day.ranges).toEqual([
      { opens: '10:00', closes: '14:00', closesNextDay: false, fromDayBefore: false },
    ]);
  });

  it('reads an ordinary day inside the seven days from the dated schedule too', () => {
    const day = hoursOn({ regular, current }, '2026-12-09', '2026-12-07');
    expect(day).toMatchObject({ basis: 'current', special: false });
    expect(day.ranges).toEqual([
      { opens: '09:00', closes: '21:00', closesNextDay: false, fromDayBefore: false },
    ]);
  });

  it('says a dated day with no period is closed all day', () => {
    const closed: PlaceHours = { ...current, specialDays: ['2026-12-10'] };
    const day = hoursOn({ regular, current: closed }, '2026-12-10', '2026-12-07');
    expect(day).toMatchObject({ basis: 'current', special: true, ranges: [] });
  });

  it('falls back to the regular week past the dated days, and marks it so', () => {
    const day = hoursOn({ regular, current }, addDays('2026-12-07', 7), '2026-12-07');
    expect(day).toMatchObject({ basis: 'regular', special: false, weekday: 1 });
    expect(day.ranges).toEqual([
      { opens: '09:00', closes: '21:00', closesNextDay: false, fromDayBefore: false },
    ]);
  });

  it('says a period that runs past midnight closes the next day', () => {
    const late: PlaceHours = {
      periods: [{ open: at(5, 22), close: at(6, 2) }],
      weekdayDescriptions: [],
      specialDays: [],
    };
    const day = hoursOn({ regular: late, current: null }, '2026-12-11', '2026-12-07');
    expect(day.ranges).toEqual([
      { opens: '22:00', closes: '02:00', closesNextDay: true, fromDayBefore: false },
    ]);
  });

  it('keeps a 24/7 place open on every day, inside the dated week and past it', () => {
    const always: PlaceHours = {
      periods: [{ open: at(0, 0), close: null }],
      weekdayDescriptions: [],
      specialDays: [],
    };
    const open = [{ opens: '00:00', closes: null, closesNextDay: false, fromDayBefore: false }];
    // Tuesday, inside the dated week: the one period opens on Sunday only.
    expect(hoursOn({ regular: always, current: always }, '2026-12-08', '2026-12-07')).toMatchObject(
      { basis: 'current', ranges: open },
    );
    expect(hoursOn({ regular: always, current: null }, '2026-12-23', '2026-12-07')).toMatchObject({
      basis: 'regular',
      ranges: open,
    });
  });

  it('carries an opening past midnight into the next day, so that day is not closed', () => {
    const late: PlaceHours = {
      periods: [{ open: at(5, 22), close: at(6, 2) }],
      weekdayDescriptions: [],
      specialDays: [],
    };
    // Saturday 2026-12-12, regular week: open from midnight until 02:00.
    expect(hoursOn({ regular: late, current: null }, '2026-12-12', '2026-12-07').ranges).toEqual([
      { opens: '00:00', closes: '02:00', closesNextDay: false, fromDayBefore: true },
    ]);
    // The dated schedule does the same, by the closing date.
    const dated: PlaceHours = {
      periods: [{ open: at(1, 22, 0, '2026-12-07'), close: at(2, 2, 0, '2026-12-08') }],
      weekdayDescriptions: [],
      specialDays: [],
    };
    expect(hoursOn({ regular: null, current: dated }, '2026-12-08', '2026-12-07').ranges).toEqual([
      { opens: '00:00', closes: '02:00', closesNextDay: false, fromDayBefore: true },
    ]);
  });

  it('carries nothing into the next day for an opening that closes at midnight', () => {
    const toMidnight: PlaceHours = {
      periods: [{ open: at(5, 18), close: at(6, 0) }],
      weekdayDescriptions: [],
      specialDays: [],
    };
    expect(
      hoursOn({ regular: toMidnight, current: null }, '2026-12-12', '2026-12-07').ranges,
    ).toEqual([]);
  });

  it('keeps every day of an opening that spans several days open', () => {
    const long: PlaceHours = {
      periods: [{ open: at(1, 9), close: at(3, 18) }],
      weekdayDescriptions: [],
      specialDays: [],
    };
    const on = (date: string) =>
      hoursOn({ regular: long, current: null }, date, '2026-12-01').ranges;
    // Monday 2026-12-14 to Wednesday the 16th.
    // Monday's closing clock is Wednesday's, so it is not told as Tuesday's.
    expect(on('2026-12-14')).toEqual([
      { opens: '09:00', closes: null, closesNextDay: true, fromDayBefore: false },
    ]);
    expect(on('2026-12-15')).toEqual([
      { opens: '00:00', closes: null, closesNextDay: false, fromDayBefore: true },
    ]);
    expect(on('2026-12-16')).toEqual([
      { opens: '00:00', closes: '18:00', closesNextDay: false, fromDayBefore: true },
    ]);
    expect(on('2026-12-17')).toEqual([]);
  });

  it('wraps a Saturday-night opening into Sunday', () => {
    const late: PlaceHours = {
      periods: [{ open: at(6, 22), close: at(0, 2) }],
      weekdayDescriptions: [],
      specialDays: [],
    };
    // Sunday 2026-12-13.
    expect(hoursOn({ regular: late, current: null }, '2026-12-13', '2026-12-01').ranges).toEqual([
      { opens: '00:00', closes: '02:00', closesNextDay: false, fromDayBefore: true },
    ]);
  });

  it('answers none when Google gave no hours', () => {
    expect(hoursOn({ regular: null, current: null }, '2026-12-08', '2026-12-07').basis).toBe(
      'none',
    );
  });
});

describe('placeToday', () => {
  it('is the place’s date from its offset, not the server’s', () => {
    // 23:30 UTC on the 7th is already the 8th in Madrid (UTC+1).
    expect(placeToday(new Date('2026-12-07T23:30:00Z'), 60, 'UTC')).toBe('2026-12-08');
  });

  it('uses the fallback zone when Google gave no offset', () => {
    expect(placeToday(new Date('2026-12-07T23:30:00Z'), null, 'Europe/Madrid')).toBe('2026-12-08');
  });
});

describe('isLocalDate and isAlwaysOpen', () => {
  it('refuses a date that does not exist', () => {
    expect(isLocalDate('2026-02-30')).toBe(false);
    expect(isLocalDate('2026-02-28')).toBe(true);
    expect(isLocalDate('28/02/2026')).toBe(false);
  });

  it('knows Google’s 24/7 shape', () => {
    expect(
      isAlwaysOpen({
        periods: [{ open: at(0, 0), close: null }],
        weekdayDescriptions: [],
        specialDays: [],
      }),
    ).toBe(true);
    expect(isAlwaysOpen(regular)).toBe(false);
  });
});
