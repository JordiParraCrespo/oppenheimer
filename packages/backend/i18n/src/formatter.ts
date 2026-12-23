import { CURRENCY_MINOR_UNITS, isCurrency, Money, SafeMath } from '@oppenheimer/math';
import type { DayBucket, FormatOptions, RelativeParts, ValueFormat } from './types';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const WEEK = 7 * DAY;
const MONTH = 30 * DAY;
const YEAR = 365 * DAY;

/**
 * `Intl.NumberFormat.format` takes an exact decimal string since ES2023
 * (Node 20+); the ES2022 lib this package compiles against only types numbers.
 */
type ExactDecimalFormat = { format(value: number | string): string };

/** An amount in minor units: an integer, or the integer string a `bigint` column arrives as. */
type MinorUnits = number | bigint | string;

const INTEGER = /^-?(?:0|[1-9]\d*)$/;

/**
 * Minor units as the major-unit amount `Intl` should print, scaled by the
 * currency's ISO 4217 minor unit. That is how an amount is stored, so it is
 * not read from `Intl`: its `maximumFractionDigits` is CLDR's display
 * precision (HUF, IDR, COP and IQD resolve to 0).
 *
 * A code the ISO table leaves out (a fund or a metal, a withdrawn one) scales
 * by 100. An amount that is no exact integer (a fraction, NaN, a number past
 * 2^53) is divided as a float: its digits were lost before it came here.
 */
function toMajorUnits(value: MinorUnits, currency: string): number | string {
  const code = currency.toUpperCase();
  const minor = exactInteger(value);
  if (minor === null) return Number(value) / 10 ** (CURRENCY_MINOR_UNITS.get(code) ?? 2);
  return isCurrency(code)
    ? Money.fromMinorUnits(minor, code).amount
    : SafeMath.multiply(minor, '0.01');
}

function exactInteger(value: MinorUnits): string | null {
  if (typeof value === 'bigint') return String(value);
  if (typeof value === 'string' && INTEGER.test(value)) return value;
  const number = Number(value);
  return Number.isSafeInteger(number) ? String(number) : null;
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
        return this.currency(
          locale,
          typeof value === 'string' || typeof value === 'bigint' ? value : Number(value),
          options.currency ?? 'EUR',
        );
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
   * (JPY 0, EUR 2, KWD 3); how many digits are shown is still the locale's. An
   * integer is handed to `Intl` as an exact decimal string, because dividing
   * it as a float drops the last cent of amounts past about 2^46. An amount
   * past 2^53 keeps its digits only as a `bigint` or a string.
   */
  currency(locale: string, minorUnits: MinorUnits, currency: string): string {
    const formatter = this.numberFormat(locale, {
      style: 'currency',
      currency,
    });
    return (formatter as ExactDecimalFormat).format(toMajorUnits(minorUnits, currency));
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
