/**
 * A place's opening hours as Google Places (New) describes them, and which
 * hours hold on one local date. Google gives two schedules: the regular week
 * (`regularOpeningHours`, by weekday), and the coming seven days from today
 * (`currentOpeningHours`, each period dated, with the days whose hours are
 * exceptional listed in `specialDays`). A date inside those seven days is read
 * from the dated schedule, so a holiday's hours are the holiday's and not the
 * usual weekday's; a date past them has only the regular week, and says so.
 *
 * Hours Google types for one kind of service (`PICKUP`, `DELIVERY`…) are a
 * schedule of their own, kept beside the place's and never merged into it:
 * a generic pickup window is not any one carrier's counter.
 */

/** A moment in a place's week: weekday 0 (Sunday) to 6, local time, and its date when Google dated it. */
export interface PlaceTime {
  day: number;
  hour: number;
  minute: number;
  /** `YYYY-MM-DD`, in the current schedule only. */
  date: string | null;
}

/** One opening: from `open` to `close`; no `close` is open from then on (Google's 24/7). */
export interface PlacePeriod {
  open: PlaceTime;
  close: PlaceTime | null;
}

export interface PlaceHours {
  periods: PlacePeriod[];
  /** Google's own line per weekday ("Monday: 9:00 AM – 2:00 PM"), in the language asked. */
  weekdayDescriptions: string[];
  /** Dates (`YYYY-MM-DD`) of the current schedule whose hours are exceptional. */
  specialDays: string[];
}

/** Hours Google typed for one service at the place: `PICKUP`, `DELIVERY`, `DRIVE_THROUGH`… */
export interface PlaceTypedHours {
  type: string;
  regular: PlaceHours | null;
  current: PlaceHours | null;
}

/** One opening on a day, in the place's local time. */
export interface DayRange {
  opens: string;
  /**
   * Null when it does not close this day or the next: open around the clock,
   * or, with `closesNextDay`, open past midnight until a later day.
   */
  closes: string | null;
  /** It closes after midnight: the next day at `closes`, or later when `closes` is null. */
  closesNextDay: boolean;
  /**
   * It opened the day before and runs past midnight into this one, so
   * `opens` is midnight: a bar open Friday 22:00–02:00 is open on Saturday
   * until 02:00.
   */
  fromDayBefore: boolean;
}

/**
 * What one date's hours are and where they came from: `current` is the dated
 * schedule (special hours applied), `regular` the usual week (any special
 * hours for that date unknown), `none` when Google gave no hours at all.
 */
export interface DayHours {
  date: string;
  weekday: number;
  basis: 'current' | 'regular' | 'none';
  /** Google marks the date as exceptional (a holiday, a closure). */
  special: boolean;
  /** Empty with a basis other than `none`: closed all day. */
  ranges: DayRange[];
}

/**
 * Google's 24/7 is one period opening Sunday at midnight and never closing,
 * so it opens on no other weekday: every day of such a place is this range.
 */
const AROUND_THE_CLOCK: DayRange = {
  opens: '00:00',
  closes: null,
  closesNextDay: false,
  fromDayBefore: false,
};

/** The days the current schedule covers: today and the six after it. */
export const CURRENT_HOURS_DAYS = 7;

const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Whether `value` is a real calendar date written `YYYY-MM-DD`. */
export function isLocalDate(value: string): boolean {
  const match = DATE.exec(value);
  if (!match) return false;
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const at = new Date(Date.UTC(year, month - 1, day));
  return at.getUTCFullYear() === year && at.getUTCMonth() === month - 1 && at.getUTCDate() === day;
}

/** The weekday of a `YYYY-MM-DD`, 0 for Sunday, as Google numbers them. */
export function weekdayOf(date: string): number {
  const [year, month, day] = date.split('-').map(Number);
  return new Date(Date.UTC(year, month - 1, day)).getUTCDay();
}

/** The date `days` after `date`. */
export function addDays(date: string, days: number): string {
  const [year, month, day] = date.split('-').map(Number);
  return new Date(Date.UTC(year, month - 1, day + days)).toISOString().slice(0, 10);
}

/**
 * Today where the place is: from its UTC offset when Google gave one, else in
 * `fallbackZone` (the person's), which is right whenever the place is near them.
 */
export function placeToday(
  now: Date,
  utcOffsetMinutes: number | null,
  fallbackZone: string,
): string {
  if (utcOffsetMinutes !== null) {
    return new Date(now.getTime() + utcOffsetMinutes * 60_000).toISOString().slice(0, 10);
  }
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: fallbackZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}

/**
 * The hours that hold on `date` (local to the place), `today` being the
 * place's today: the dated schedule inside its seven days, else the regular
 * week. Each period is cut to the day: on the day it opens it says it closes
 * the next day when it runs past midnight, and every later day it reaches
 * lists it from midnight, so a day open only after midnight, or in the middle
 * of a period of several days, never reads as closed.
 */
export function hoursOn(
  hours: { regular: PlaceHours | null; current: PlaceHours | null },
  date: string,
  today: string,
): DayHours {
  const weekday = weekdayOf(date);
  const inCurrent = date >= today && date < addDays(today, CURRENT_HOURS_DAYS);
  if (hours.current && inCurrent) {
    return {
      date,
      weekday,
      basis: 'current',
      special: hours.current.specialDays.includes(date),
      ranges: isAlwaysOpen(hours.current)
        ? [AROUND_THE_CLOCK]
        : rangesOf(hours.current.periods, date, true),
    };
  }
  if (hours.regular) {
    return {
      date,
      weekday,
      basis: 'regular',
      special: false,
      ranges: isAlwaysOpen(hours.regular)
        ? [AROUND_THE_CLOCK]
        : rangesOf(hours.regular.periods, date, false),
    };
  }
  return { date, weekday, basis: 'none', special: false, ranges: [] };
}

/** A schedule that is one period opening Sunday at midnight and never closing: Google's 24/7. */
export function isAlwaysOpen(hours: PlaceHours | null): boolean {
  if (!hours || hours.periods.length !== 1) return false;
  const [only] = hours.periods;
  return !only.close && only.open.day === 0 && only.open.hour === 0 && only.open.minute === 0;
}

/** `09:05`. */
export function clockOf(time: Pick<PlaceTime, 'hour' | 'minute'>): string {
  return `${String(time.hour).padStart(2, '0')}:${String(time.minute).padStart(2, '0')}`;
}

const DAY_MINUTES = 24 * 60;
const WEEK_MINUTES = 7 * DAY_MINUTES;

/** Days since 1970-01-01 of a `YYYY-MM-DD`. */
function dayNumberOf(date: string): number {
  const [year, month, day] = date.split('-').map(Number);
  return Math.round(Date.UTC(year, month - 1, day) / 86_400_000);
}

/**
 * Where a moment sits on one line: minutes since the epoch for a dated
 * period (both ends dated), minutes into the week for the regular one.
 */
function minuteOf(time: PlaceTime, dated: boolean): number {
  const base = dated && time.date ? dayNumberOf(time.date) : time.day;
  return base * DAY_MINUTES + time.hour * 60 + time.minute;
}

/**
 * The day's ranges, each period cut to the day: what runs on from before
 * midnight starts at 00:00, what runs past the next midnight says so, and a
 * period that covers the whole day (Monday 09:00 to Wednesday 18:00, on the
 * Tuesday) is open all of it. A weekly period that closes on an earlier
 * weekday than it opens wraps into the next week.
 */
function rangesOf(periods: readonly PlacePeriod[], date: string, dated: boolean): DayRange[] {
  const ranges: (DayRange & { start: number })[] = [];
  for (const period of periods) {
    const both = dated && Boolean(period.open.date) && Boolean(period.close?.date ?? true);
    const dayStart = (both ? dayNumberOf(date) : weekdayOf(date)) * DAY_MINUTES;
    const open = minuteOf(period.open, both);
    if (!period.close) {
      if (open >= dayStart && open < dayStart + DAY_MINUTES) {
        ranges.push({ ...rangeFrom(period.open), closes: null, start: open });
      }
      continue;
    }
    let close = minuteOf(period.close, both);
    if (!both && close <= open) close += WEEK_MINUTES;
    // A weekly period can reach the asked weekday in this week or, wrapping, the next.
    for (const shift of both ? [0] : [0, WEEK_MINUTES]) {
      const start = Math.max(open, dayStart + shift);
      const end = Math.min(close, dayStart + shift + DAY_MINUTES);
      if (end <= start) continue;
      const fromDayBefore = start > open;
      const dayEnd = dayStart + shift + DAY_MINUTES;
      const pastMidnight = close >= dayEnd;
      // Its closing clock is only told when it closes by the next midnight:
      // a later one would read as tomorrow's.
      const closesWithinADay = close <= dayEnd + DAY_MINUTES;
      ranges.push({
        opens: fromDayBefore ? '00:00' : clockOf(period.open),
        closes: (fromDayBefore && pastMidnight) || !closesWithinADay ? null : clockOf(period.close),
        closesNextDay: !fromDayBefore && pastMidnight,
        fromDayBefore,
        start: start - shift,
      });
    }
  }
  return ranges.sort((a, b) => a.start - b.start).map(({ start: _start, ...range }) => range);
}

function rangeFrom(open: PlaceTime): DayRange {
  return { opens: clockOf(open), closes: null, closesNextDay: false, fromDayBefore: false };
}
