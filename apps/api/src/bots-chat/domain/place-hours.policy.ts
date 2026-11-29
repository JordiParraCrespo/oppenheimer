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
  /** Null when it does not close (open around the clock). */
  closes: string | null;
  /** It closes after midnight, on the next day. */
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
 * week. A period is listed on the day it opens, saying it closes the next
 * day when it runs past midnight, and again on that next day, from midnight
 * until it closes, so a day open only after midnight never reads as closed.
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
        : rangesOf(hours.current.periods, (time) =>
            time.date ? time.date === date : time.day === weekday,
          ),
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
        : rangesOf(hours.regular.periods, (time) => time.day === weekday),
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

/** Whether a period closes on a later day than it opens. */
function crossesMidnight(period: PlacePeriod): boolean {
  if (!period.close) return false;
  return period.close.date && period.open.date
    ? period.close.date !== period.open.date
    : period.close.day !== period.open.day;
}

/**
 * The day's ranges, `isOnDay` saying whether a moment falls on it: first what
 * runs on from the night before (closing after midnight on this day), then
 * what opens on it, by opening time.
 */
function rangesOf(
  periods: readonly PlacePeriod[],
  isOnDay: (time: PlaceTime) => boolean,
): DayRange[] {
  const carried = periods.flatMap((period): DayRange[] => {
    const close = period.close;
    if (!close || !crossesMidnight(period) || !isOnDay(close) || isOnDay(period.open)) return [];
    if (close.hour === 0 && close.minute === 0) return [];
    return [{ opens: '00:00', closes: clockOf(close), closesNextDay: false, fromDayBefore: true }];
  });
  const opening = periods
    .filter((period) => isOnDay(period.open))
    .sort((a, b) => a.open.hour * 60 + a.open.minute - (b.open.hour * 60 + b.open.minute))
    .map((period) => ({
      opens: clockOf(period.open),
      closes: period.close ? clockOf(period.close) : null,
      closesNextDay: crossesMidnight(period),
      fromDayBefore: false,
    }));
  return [...carried, ...opening];
}
