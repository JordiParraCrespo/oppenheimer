import { Duration, Time } from '@oppenheimer/backend-core';
import {
  CALENDAR_DAY_PARTS_PATTERN,
  zonedWallTimeToInstant,
} from '@oppenheimer/shared/automations';
import { promptText } from '../../../domain/tools/bot-prompt-text.policy';
import type {
  WeatherForecast,
  WeatherInstant,
  WeatherInterval,
  WeatherValue,
  WeatherWarning,
} from '../domain/weather-forecast.policy';
import { xmlElements, xmlFirstText, xmlTextOf } from './aemet-xml.util';

/** A feed that is not what AEMET publishes: its shape changed, or the body is not the feed. */
export class AemetFeedUnreadableError extends Error {}

/** One warning the regional RSS lists: its title, its CAP document and its zone. */
export interface AemetWarningItem {
  title: string;
  url: string;
  zone: string;
}

/** What a region's warnings RSS says: until when it lists every warning, and the warnings it lists. */
export interface AemetWarningsFeed {
  coveredUntil: Date | null;
  items: readonly AemetWarningItem[];
}

interface Day {
  year: number;
  month: number;
  day: number;
}

function dayOf(date: string | undefined): Day | null {
  const match = CALENDAR_DAY_PARTS_PATTERN.exec(date ?? '');
  if (!match) return null;
  return { year: Number(match[1]), month: Number(match[2]), day: Number(match[3]) };
}

function nextDay({ year, month, day }: Day): Day {
  const next = new Date(Date.UTC(year, month - 1, day + 1));
  return { year: next.getUTCFullYear(), month: next.getUTCMonth() + 1, day: next.getUTCDate() };
}

/** An hour on the place's clock as an instant. */
function wallHour(day: Day, hour: number, timeZone: string): Date {
  return new Date(zonedWallTimeToInstant({ ...day, hour, minute: 0 }, timeZone));
}

/** `0` and `12.5` are values, `Ip` a trace (under 0.1 mm), an empty or unknown text unavailable. */
function forecastValueOf(text: string): WeatherValue {
  if (text === '') return null;
  if (/^ip$/i.test(text)) return 'trace';
  const value = Number(text.replace(',', '.'));
  return Number.isFinite(value) ? value : null;
}

/** The two-digit `periodo` of an hourly element, or null. */
function hourOf(period: string | undefined): number | null {
  if (!period || !/^\d{2}$/.test(period)) return null;
  const hour = Number(period);
  return hour < 24 ? hour : null;
}

/**
 * Reads AEMET's feeds for `weather_forecast`. The conventions, as checked
 * against AEMET's own documents on 2026-11-29 (the fixtures under
 * `__tests__/fixtures/aemet/` are those days' files):
 *
 * - **The hourly forecast** is `www.aemet.es/xml/municipios_h/localidad_h_<INE>.xml`,
 *   the file the municipality's hourly table offers as its XML download,
 *   with the same values as that table. Its hours (`periodo="HH"` under
 *   `<dia fecha>`) are the municipality's own clock: the Canary files start
 *   an hour earlier than the mainland's for the same model run.
 * - **Instantaneous values** (`temperatura`) are for the hour itself.
 * - **Values accumulated over an hour** (`precipitacion`, `racha_max`) at
 *   `HH` are from `HH:00` to the next hour. The hourly table says so for
 *   these very fields ("la precipitación a las 09:00 corresponde a la
 *   acumulada entre las 09:00 y 10:00"), and the XML's `racha_max` per
 *   `periodo` matches the table's row of the same hour. AEMET's generic
 *   interpretation guide describes the preceding hour instead; it is not
 *   this feed's convention, so the label alone is never read either way.
 * - **Probabilities** (`prob_precipitacion periodo="0713"`) are for six
 *   hours, already on the local clock (`0713` in winter, `0006` in the
 *   Canaries), ending the next day when the end is not after the start.
 * - **`elaborado`** has no offset and is UTC: it matches the file's
 *   `Last-Modified` to the minute, for the mainland and the Canaries alike.
 * - **The warnings** are each region's RSS
 *   (`documentos_d/eltiempo/prediccion/avisos/rss/CAP_AFAC<nn>_RSS.xml`):
 *   one item for the region's full state, whose description says until
 *   when it lists every warning, and one item per warning, linking its CAP
 *   document, whose file name carries its zone (`AFAZ<region><province><zone>`).
 */
export class AemetForecastMapper {
  static toForecast(xml: string, timeZone: string): WeatherForecast {
    const issued = xmlFirstText(xml, 'elaborado');
    const issuedAt = issued ? new Date(`${issued}Z`) : null;
    if (!issuedAt || Number.isNaN(issuedAt.getTime())) {
      throw new AemetFeedUnreadableError(promptText('weather/tools.feed-no-issue-time'));
    }
    const temperature: WeatherInstant[] = [];
    const precipitation: WeatherInterval[] = [];
    const gust: WeatherInterval[] = [];
    const precipitationProbability: WeatherInterval[] = [];
    for (const element of xmlElements(xml, 'dia')) {
      const day = dayOf(element.attributes.fecha);
      if (!day) continue;
      const hourly = (tag: string, push: (start: Date, value: WeatherValue) => void) => {
        for (const item of xmlElements(element.inner, tag)) {
          const hour = hourOf(item.attributes.periodo);
          if (hour !== null)
            push(wallHour(day, hour, timeZone), forecastValueOf(xmlTextOf(item.inner)));
        }
      };
      hourly('temperatura', (at, value) => temperature.push({ at, value }));
      const accumulated = (list: WeatherInterval[]) => (start: Date, value: WeatherValue) =>
        list.push({ start, end: Time.fromDate(start).add(Duration.hours(1)).toDate(), value });
      hourly('precipitacion', accumulated(precipitation));
      hourly('racha_max', accumulated(gust));
      for (const item of xmlElements(element.inner, 'prob_precipitacion')) {
        const period = /^(\d{2})(\d{2})$/.exec(item.attributes.periodo ?? '');
        if (!period) continue;
        const from = Number(period[1]);
        const to = Number(period[2]);
        if (from > 23 || to > 24) continue;
        const endsNextDay = to <= from || to === 24;
        precipitationProbability.push({
          start: wallHour(day, from, timeZone),
          end: wallHour(endsNextDay ? nextDay(day) : day, to % 24, timeZone),
          value: forecastValueOf(xmlTextOf(item.inner)),
        });
      }
    }
    const hours = [
      ...temperature.map((item) => item.at),
      ...precipitation.map((item) => item.start),
    ];
    const times = hours.map((at) => at.getTime());
    return {
      issuedAt,
      coverage:
        times.length > 0
          ? {
              start: new Date(Math.min(...times)),
              end: Time.fromEpochMilliseconds(Math.max(...times))
                .add(Duration.hours(1))
                .toDate(),
            }
          : null,
      temperature,
      precipitation,
      gust,
      precipitationProbability,
    };
  }

  static toWarningsFeed(xml: string): AemetWarningsFeed {
    const items = xmlElements(xml, 'item').map((item) => ({
      title: xmlFirstText(item.inner, 'title') ?? '',
      url: xmlFirstText(item.inner, 'link') ?? '',
      description: xmlFirstText(item.inner, 'description') ?? '',
    }));
    const summary = items.find((item) => item.url.endsWith('.tar.gz'));
    if (!summary)
      throw new AemetFeedUnreadableError(promptText('weather/tools.feed-no-full-state'));
    const warnings: AemetWarningItem[] = [];
    for (const item of items) {
      const zone = /_AFAZ(\d{6})[^/]*\.xml$/.exec(item.url)?.[1];
      if (zone) warnings.push({ title: item.title, url: item.url, zone });
    }
    return { coveredUntil: coveredUntilOf(summary.description), items: warnings };
  }

  /** A CAP warning in force, or null for one that is not (a test, a cancellation). */
  static toWarning(xml: string): WeatherWarning | null {
    const status = xmlFirstText(xml, 'status');
    // A body that is not a CAP alert (a maintenance page, a cut file) is unread, never "not in force".
    if (xmlElements(xml, 'alert').length === 0 || status === null) {
      throw new AemetFeedUnreadableError(promptText('weather/tools.feed-no-info'));
    }
    if (status !== 'Actual') return null;
    if (xmlFirstText(xml, 'msgType') === 'Cancel') return null;
    const infos = xmlElements(xml, 'info');
    const info =
      infos.find((candidate) => xmlFirstText(candidate.inner, 'language') === 'en-GB') ?? infos[0];
    if (!info) throw new AemetFeedUnreadableError(promptText('weather/tools.feed-no-info'));
    const text = (tag: string) => xmlFirstText(info.inner, tag) ?? '';
    const dateOf = (tag: string) => {
      const at = new Date(text(tag));
      return Number.isNaN(at.getTime()) ? null : at;
    };
    const [area] = xmlElements(info.inner, 'area');
    const level = xmlElements(info.inner, 'parameter').find(
      (parameter) => xmlFirstText(parameter.inner, 'valueName') === 'AEMET-Meteoalerta nivel',
    );
    return {
      area: area ? (xmlFirstText(area.inner, 'areaDesc') ?? '') : '',
      zone: area ? xmlFirstText(area.inner, 'value') : null,
      event: text('event'),
      level: level ? xmlFirstText(level.inner, 'value') : null,
      severity: text('severity') || 'Unknown',
      onset: dateOf('onset') ?? dateOf('effective'),
      expires: dateOf('expires'),
      headline: text('headline'),
      description: text('description'),
    };
  }
}

/** "23:59" is through the end of that minute: its last second. */
const MINUTE_LAST_SECOND = Duration.seconds(59);

/** "… a 23:59 01-12-2026 CET (UTC+1)." as an instant, or null when the sentence is not there. */
function coveredUntilOf(description: string): Date | null {
  const match =
    / a (\d{2}):(\d{2}) (\d{2})-(\d{2})-(\d{4}) [A-Z]+ \(UTC(?:([+-]\d{1,2})(?::?(\d{2}))?)?\)/.exec(
      description,
    );
  if (!match) return null;
  const [, hour, minute, day, month, year, offsetHours, offsetMinutes] = match;
  // "WET (UTC)" in the Canaries' winter carries no offset: it is zero.
  const hours = Number(offsetHours ?? 0);
  const offset = hours * 60 + Math.sign(hours) * Number(offsetMinutes ?? 0);
  const local = Date.UTC(
    Number(year),
    Number(month) - 1,
    Number(day),
    Number(hour),
    Number(minute),
  );
  return Time.fromEpochMilliseconds(local)
    .subtract(Duration.minutes(offset))
    .add(MINUTE_LAST_SECOND)
    .toDate();
}
