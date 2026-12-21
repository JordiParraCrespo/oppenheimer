import type { DayBucket, FormatOptions, RelativeParts, ValueFormat } from './types';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const WEEK = 7 * DAY;
const MONTH = 30 * DAY;
const YEAR = 365 * DAY;

/**
 * ISO 4217 minor units for the currencies whose exponent is not 2; every other
 * code, including the funds and metals with none, scales by 100. This is how
 * an amount is stored, so it is not read from `Intl`: its
 * `maximumFractionDigits` is CLDR's display precision (HUF, IDR, COP and IQD
 * resolve to 0), and it moves with the runtime's ICU version.
 */
const ISO_4217_MINOR_UNITS: Readonly<Record<string, number>> = {
  BIF: 0,
  CLP: 0,
  DJF: 0,
  GNF: 0,
  ISK: 0,
  JPY: 0,
  KMF: 0,
  KRW: 0,
  PYG: 0,
  RWF: 0,
  UGX: 0,
  UYI: 0,
  VND: 0,
  VUV: 0,
  XAF: 0,
  XOF: 0,
  XPF: 0,
  BHD: 3,
  IQD: 3,
  JOD: 3,
  KWD: 3,
  LYD: 3,
  OMR: 3,
  TND: 3,
  CLF: 4,
  UYW: 4,
};

/**
 * `Intl.NumberFormat.format` takes an exact decimal string since ES2023
 * (Node 20+); the ES2022 lib this package compiles against only types numbers.
 */
type ExactDecimalFormat = { format(value: number | string): string };

/**
 * Minor units as the major-unit amount `Intl` should print. A safe integer
 * becomes an exact decimal string; anything else (a fraction, NaN, an integer
 * already past float precision) is divided, as it was before.
 */
function toMajorUnits(minorUnits: number, digits: number): number | string {
  if (!Number.isSafeInteger(minorUnits)) return minorUnits / 10 ** digits;
  if (digits === 0) return minorUnits;
  const sign = minorUnits < 0 ? '-' : '';
  const magnitude = String(Math.abs(minorUnits)).padStart(digits + 1, '0');
  return `${sign}${magnitude.slice(0, -digits)}.${magnitude.slice(-digits)}`;
}

/**
 * Locale- and timezone-aware value formatting, built on `Intl`.
 *
 * Everything shown that is not a plain string goes through here: money,
 * counts, dates and relative times. The point of centralizing it
 * is that "€31,400.00" and "31.400,00 €" are the *same* stored value — the
 * difference is entirely the reader's, and no call site should be deciding it.
 *
 * Formatter instances are cached per (locale, options) because constructing an
 * `Intl.NumberFormat` is the expensive part and a page formats dozens of
 * values through the same handful of configurations.
 */
export class Formatter {
  private readonly numberFormats = new Map<string, Intl.NumberFormat>();
  private readonly dateFormats = new Map<string, Intl.DateTimeFormat>();
  private readonly relativeFormats = new Map<string, Intl.RelativeTimeFormat>();

  /**
   * Format by name. Unknown formats fall through to `text` rather than
   * throwing: a value that renders as a plain number is a cosmetic defect, and
   * taking the page down over one is not a trade worth making at read time.
   */
  format(
    locale: string,
    value: unknown,
    format: ValueFormat = 'text',
    options: FormatOptions = {},
  ): string {
    if (value === null || value === undefined) return '';

    switch (format) {
      case 'currency':
        return this.currency(locale, Number(value), options.currency ?? 'EUR');
      case 'number':
        return this.number(locale, Number(value));
      case 'percent':
        return this.percent(locale, Number(value));
      case 'date':
        return this.date(locale, this.toDate(value), options.timeZone);
      case 'datetime':
        return this.dateTime(locale, this.toDate(value), options.timeZone);
      case 'relative':
        return this.relative(locale, this.toDate(value), options.now);
      default:
        return String(value);
    }
  }

  /**
   * Money, from **minor units**. The database stores 3140000 and the reader
   * sees €31,400.00 — nothing between the two ever holds a float.
   *
   * How many minor units make a major one is the currency's ISO 4217 exponent
   * (JPY 0, EUR 2, KWD 3); how many digits are shown is still the locale's. A
   * safe integer is handed to `Intl` as an exact decimal string, because
   * dividing it as a float drops the last cent of amounts past about 2^46.
   */
  currency(locale: string, minorUnits: number, currency: string): string {
    const formatter = this.numberFormat(locale, {
      style: 'currency',
      currency,
    });
    const digits = ISO_4217_MINOR_UNITS[currency.toUpperCase()] ?? 2;
    return (formatter as ExactDecimalFormat).format(toMajorUnits(minorUnits, digits));
  }

  number(locale: string, value: number): string {
    return this.numberFormat(locale, {}).format(value);
  }

  /** `value` is a ratio: `0.38` renders as `38%`. */
  percent(locale: string, value: number): string {
    return this.numberFormat(locale, {
      style: 'percent',
      maximumFractionDigits: 1,
    }).format(value);
  }

  /** A signed ratio, for deltas like a `−38%` impressions drop. */
  percentDelta(locale: string, value: number): string {
    return this.numberFormat(locale, {
      style: 'percent',
      maximumFractionDigits: 1,
      signDisplay: 'exceptZero',
    }).format(value);
  }

  date(locale: string, value: Date, timeZone = 'UTC'): string {
    return this.dateFormat(locale, { dateStyle: 'medium', timeZone }).format(value);
  }

  dateTime(locale: string, value: Date, timeZone = 'UTC'): string {
    return this.dateFormat(locale, {
      dateStyle: 'medium',
      timeStyle: 'short',
      timeZone,
    }).format(value);
  }

  /** Long form — "2 hours ago" / "hace 2 horas" — for body copy. */
  relative(locale: string, value: Date, now: Date = new Date()): string {
    const { unit, count } = this.relativeParts(value, now);
    if (unit === 'now') return this.relativeFormat(locale).format(0, 'second');
    return this.relativeFormat(locale).format(-count, unit);
  }

  /** The unit and count behind a relative time, without the words (see `RelativeParts`). */
  relativeParts(value: Date, now: Date = new Date()): RelativeParts {
    const elapsed = Math.max(0, now.getTime() - value.getTime());

    if (elapsed < MINUTE) return { unit: 'now', count: 0 };
    if (elapsed < HOUR) return { unit: 'minute', count: Math.floor(elapsed / MINUTE) };
    if (elapsed < DAY) return { unit: 'hour', count: Math.floor(elapsed / HOUR) };
    if (elapsed < WEEK) return { unit: 'day', count: Math.floor(elapsed / DAY) };
    if (elapsed < MONTH) return { unit: 'week', count: Math.floor(elapsed / WEEK) };
    if (elapsed < YEAR) return { unit: 'month', count: Math.floor(elapsed / MONTH) };
    return { unit: 'year', count: Math.floor(elapsed / YEAR) };
  }

  /**
   * Which day-heading an instant belongs under, **in the reader's zone**.
   *
   * An instant at 23:30 in Madrid is "today" to a Madrid reader and
   * "yesterday" to a UTC one. Computing this on the server, from the resolved
   * timezone, is what stops the client re-deriving date boundaries it does not
   * have the timezone to get right.
   */
  dayBucket(value: Date, now: Date = new Date(), timeZone = 'UTC'): DayBucket {
    const day = this.isoDay(value, timeZone);
    if (day === this.isoDay(now, timeZone)) return 'today';
    if (day === this.isoDay(new Date(now.getTime() - DAY), timeZone)) return 'yesterday';
    return 'earlier';
  }

  /** `YYYY-MM-DD` for an instant as seen in `timeZone`. */
  isoDay(value: Date, timeZone = 'UTC'): string {
    const parts = this.dateFormat('en-CA', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      timeZone,
    }).format(value);
    // en-CA renders ISO-ordered dates, so this is already `YYYY-MM-DD`.
    return parts;
  }

  private toDate(value: unknown): Date {
    if (value instanceof Date) return value;
    return new Date(String(value));
  }

  private numberFormat(locale: string, options: Intl.NumberFormatOptions): Intl.NumberFormat {
    const key = `${locale}:${JSON.stringify(options)}`;
    const cached = this.numberFormats.get(key);
    if (cached) return cached;
    const created = new Intl.NumberFormat(locale, options);
    this.numberFormats.set(key, created);
    return created;
  }

  private dateFormat(locale: string, options: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
    const key = `${locale}:${JSON.stringify(options)}`;
    const cached = this.dateFormats.get(key);
    if (cached) return cached;
    const created = new Intl.DateTimeFormat(locale, options);
    this.dateFormats.set(key, created);
    return created;
  }

  private relativeFormat(locale: string): Intl.RelativeTimeFormat {
    const cached = this.relativeFormats.get(locale);
    if (cached) return cached;
    const created = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' });
    this.relativeFormats.set(locale, created);
    return created;
  }
}
