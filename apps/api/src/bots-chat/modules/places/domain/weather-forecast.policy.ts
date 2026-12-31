import { wallTimeAt, zonedWallTimeToInstant } from '@oppenheimer/shared/automations';
import { Duration, Time } from '@oppenheimer/shared/time';
import { type BotStepCause, causeOf } from '../../../domain/messages/bot-step-cause.policy';

/**
 * What `weather_forecast` decides once a provider has answered: which of the
 * forecast's values fall in the window asked about, whether the forecast is
 * still fit to answer with, and which official warnings bear on the window.
 * Provider-neutral: a provider's feed is mapped onto these shapes where it is
 * read, with the interval each value is for written out, so nothing here
 * guesses what an hour label means.
 *
 * Three rules hold everywhere:
 * - a value keeps the interval it was forecast for: an accumulation's start
 *   and end, an instant's time, a six-hour probability as six hours (never
 *   split into hours);
 * - a value the feed did not give is `null`, said as "unavailable", never 0;
 * - a window the feed does not reach is said to be outside its coverage, and
 *   warnings that could not be read are never "no warnings".
 */

/** A value as forecast: a number, a trace (under the provider's smallest step), or unavailable. */
export type WeatherValue = number | 'trace' | null;

/** A value for one moment: temperature at 10:00. */
export interface WeatherInstant {
  at: Date;
  value: WeatherValue;
}

/** A value for an interval, `[start, end)`: rain from 10:00 to 11:00, a probability from 07:00 to 13:00. */
export interface WeatherInterval {
  start: Date;
  end: Date;
  value: WeatherValue;
}

/** One provider's forecast for one place, every time an absolute instant. */
export interface WeatherForecast {
  /** When the provider issued it. */
  issuedAt: Date;
  /** The hours the hourly values reach, `[start, end)`; null when the feed held none. */
  coverage: { start: Date; end: Date } | null;
  /** Air temperature, °C, at each hour. */
  temperature: readonly WeatherInstant[];
  /** Precipitation accumulated over each interval, mm. */
  precipitation: readonly WeatherInterval[];
  /** The strongest gust over each interval, km/h. */
  gust: readonly WeatherInterval[];
  /** The chance of any precipitation over each interval, %. */
  precipitationProbability: readonly WeatherInterval[];
}

/** One official warning, as its issuer wrote it. */
export interface WeatherWarning {
  /** The warning zone's name ("Litoral de Barcelona"). */
  area: string;
  /** The issuer's code for the zone, when it gave one. */
  zone: string | null;
  event: string;
  /** The issuer's own level ("amarillo", "naranja", "rojo"), when it gave one. */
  level: string | null;
  /** CAP severity: Minor, Moderate, Severe, Extreme or Unknown. */
  severity: string;
  /** From when it holds; null when the warning did not say. */
  onset: Date | null;
  /** Until when it holds; null when the warning did not say. */
  expires: Date | null;
  headline: string;
  description: string;
}

/** What reading the warnings came to. */
export type WeatherWarnings =
  | { kind: 'unavailable'; reason: string }
  | {
      kind: 'read';
      /** Until when the feed says it lists every warning; null when it did not say. */
      coveredUntil: Date | null;
      warnings: readonly WeatherWarning[];
      /** Warnings the feed listed whose text could not be read, by title. */
      unread: readonly string[];
    };

/** The window asked about, `[start, end)`. */
export interface WeatherWindow {
  start: Date;
  end: Date;
}

const HOUR = Duration.hours(1).toMilliseconds();

/**
 * A forecast older than this is not answered from. AEMET issues its hourly
 * forecast four times a day; one that has missed two issues is a feed that
 * stopped, not a forecast.
 */
export const FORECAST_STALE_AFTER_MS = Duration.hours(12).toMilliseconds();

/** The widest window one call answers: the hourly forecast reaches about two days. */
export const WEATHER_WINDOW_MAX_MS = Duration.days(3).toMilliseconds();

/** One hour of the window: the temperature at its start, and what accumulates over it. */
export interface WeatherHourRow {
  start: Date;
  end: Date;
  temperature: WeatherValue;
  precipitation: WeatherValue;
  gust: WeatherValue;
}

export type WeatherWindowAnswer =
  | { kind: 'stale'; issuedAt: Date }
  | { kind: 'outside'; coverage: { start: Date; end: Date } | null }
  | {
      kind: 'window';
      issuedAt: Date;
      hours: readonly WeatherHourRow[];
      /** The temperature at the window's end, when it falls on an hour the feed gives. */
      endTemperature: WeatherInstant | null;
      /** Every probability whose interval overlaps the window, whole. */
      probabilities: readonly WeatherInterval[];
      /** The part of the window before the forecast's first hour, when there is one. */
      before: WeatherWindow | null;
      /** The part of the window after the forecast's last hour, when there is one. */
      after: WeatherWindow | null;
    };

/** The same, or why the provider gave no forecast to read. */
export type WeatherForecastAnswer = WeatherWindowAnswer | { kind: 'failed'; reason: string };

/** Why there is no forecast for the window, on the call's line in the person's chat; null when there is one. */
export function noForecastReason(answer: WeatherForecastAnswer): BotStepCause | string | null {
  switch (answer.kind) {
    case 'failed':
      return answer.reason;
    case 'stale':
      return causeOf('forecastStale');
    case 'outside':
      return causeOf(answer.coverage ? 'forecastOutside' : 'forecastEmpty');
    case 'window':
      return null;
  }
}

function overlaps(interval: { start: Date; end: Date }, window: WeatherWindow): boolean {
  return interval.start < window.end && interval.end > window.start;
}

function byStart(intervals: readonly WeatherInterval[]): Map<number, WeatherValue> {
  return new Map(
    intervals
      .filter(
        (interval) =>
          Time.fromDate(interval.end).since(Time.fromDate(interval.start)).toMilliseconds() ===
          HOUR,
      )
      .map((interval) => [interval.start.getTime(), interval.value]),
  );
}

/**
 * The forecast's values for the window. Each hour that overlaps it is a row;
 * an hour the feed did not give a value for keeps its row with that value
 * unavailable. Probabilities stay the intervals they were given for.
 */
export function forecastForWindow(
  forecast: WeatherForecast,
  window: WeatherWindow,
  now: Date,
): WeatherWindowAnswer {
  if (
    Time.fromDate(now)
      .since(Time.fromDate(forecast.issuedAt))
      .compareTo(Duration.milliseconds(FORECAST_STALE_AFTER_MS)) > 0
  ) {
    return { kind: 'stale', issuedAt: forecast.issuedAt };
  }
  const { coverage } = forecast;
  if (!coverage || !overlaps(coverage, window)) return { kind: 'outside', coverage };

  const temperatures = new Map(forecast.temperature.map((item) => [item.at.getTime(), item.value]));
  const precipitation = byStart(forecast.precipitation);
  const gusts = byStart(forecast.gust);
  const from = Math.max(window.start.getTime(), coverage.start.getTime());
  const to = Math.min(window.end.getTime(), coverage.end.getTime());
  const hours: WeatherHourRow[] = [];
  for (let at = Math.floor(from / HOUR) * HOUR; at < to; at += HOUR) {
    hours.push({
      start: new Date(at),
      end: Time.fromEpochMilliseconds(at).add(Duration.hours(1)).toDate(),
      temperature: temperatures.get(at) ?? null,
      precipitation: precipitation.get(at) ?? null,
      gust: gusts.get(at) ?? null,
    });
  }
  const atEnd = temperatures.get(window.end.getTime());
  return {
    kind: 'window',
    issuedAt: forecast.issuedAt,
    hours,
    endTemperature:
      atEnd === undefined || hours.some((row) => row.start.getTime() === window.end.getTime())
        ? null
        : { at: window.end, value: atEnd },
    probabilities: forecast.precipitationProbability.filter((item) => overlaps(item, window)),
    before: window.start < coverage.start ? { start: window.start, end: coverage.start } : null,
    after: window.end > coverage.end ? { start: coverage.end, end: window.end } : null,
  };
}

export type WeatherWarningsAnswer =
  | { kind: 'unavailable'; reason: string }
  | {
      kind: 'read';
      inWindow: readonly WeatherWarning[];
      unread: readonly string[];
      /** The feed did not say how far it reaches, or reaches short of the window's end. */
      coverageShort: boolean;
      coveredUntil: Date | null;
    };

/**
 * The warnings that bear on the window: every one whose validity overlaps
 * it, and every one whose validity is unknown (it cannot be ruled out). The
 * answer carries what keeps "none" from being said: warnings left unread,
 * and a feed that does not reach the window's end, or does not say.
 */
export function warningsForWindow(
  warnings: WeatherWarnings,
  window: WeatherWindow,
): WeatherWarningsAnswer {
  if (warnings.kind === 'unavailable') return warnings;
  const inWindow = warnings.warnings.filter(
    (warning) =>
      (warning.onset === null || warning.onset < window.end) &&
      (warning.expires === null || warning.expires > window.start),
  );
  return {
    kind: 'read',
    inWindow,
    unread: warnings.unread,
    coverageShort: warnings.coveredUntil === null || warnings.coveredUntil < window.end,
    coveredUntil: warnings.coveredUntil,
  };
}

/** Whether the warnings answer may say there are none in the window. */
export function noWarningsInWindow(answer: WeatherWarningsAnswer): boolean {
  return (
    answer.kind === 'read' &&
    answer.inWindow.length === 0 &&
    answer.unread.length === 0 &&
    !answer.coverageShort
  );
}

const pad = (value: number): string => String(value).padStart(2, '0');

/** An instant on the place's clock, with its offset: `2026-11-30 10:00 (UTC+01:00)`. */
export function localTimeOf(instant: Date, timeZone: string): string {
  const wall = wallTimeAt(instant.getTime(), timeZone);
  const asUtc = Date.UTC(wall.year, wall.month - 1, wall.day, wall.hour, wall.minute);
  // The wall clock was read to the minute, so it is short of the offset by the instant's seconds.
  const offsetMinutes = Math.ceil(
    Time.fromEpochMilliseconds(asUtc).since(Time.fromDate(instant)).toMinutes(),
  );
  const sign = offsetMinutes < 0 ? '-' : '+';
  const abs = Math.abs(offsetMinutes);
  return `${wall.year}-${pad(wall.month)}-${pad(wall.day)} ${pad(wall.hour)}:${pad(wall.minute)} (UTC${sign}${pad(Math.floor(abs / 60))}:${pad(abs % 60)})`;
}

/** An interval on the place's clock: `2026-11-30 10:00 → 11:00 (UTC+01:00)` when it stays in one day and offset. */
export function localIntervalOf(start: Date, end: Date, timeZone: string): string {
  const from = localTimeOf(start, timeZone);
  const to = localTimeOf(end, timeZone);
  const fromDay = from.slice(0, 10);
  const fromOffset = from.slice(16);
  if (to.slice(0, 10) === fromDay && to.slice(16) === fromOffset) {
    return `${from.slice(0, 16)} → ${to.slice(11, 16)}${fromOffset}`;
  }
  return `${from} → ${to}`;
}

/** A value as the model reads it, with its unit; never 0 for what was not given. */
export function weatherValueText(value: WeatherValue, unit: string, trace: string): string {
  if (value === null) return 'unavailable';
  if (value === 'trace') return trace;
  return `${value} ${unit}`;
}

/**
 * A time a call gives: `2026-11-30T10:00` with no offset is on the place's
 * clock (a race at ten in Barcelona is ten in Barcelona, whatever the
 * server's zone); one with an offset or `Z` is that instant. Null when it
 * is neither.
 */
export function windowInstantOf(text: string, timeZone: string): Date | null {
  const wall = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::00(?:\.0+)?)?$/.exec(text.trim());
  if (wall) {
    const [year = 0, month = 0, day = 0, hour = 0, minute = 0] = wall.slice(1).map(Number);
    const date = new Date(Date.UTC(year, month - 1, day));
    if (date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
    if (hour > 23 || minute > 59) return null;
    return new Date(zonedWallTimeToInstant({ year, month, day, hour, minute }, timeZone));
  }
  if (!/(?:Z|[+-]\d{2}:?\d{2})$/i.test(text.trim())) return null;
  const at = new Date(text.trim());
  return Number.isNaN(at.getTime()) ? null : at;
}
