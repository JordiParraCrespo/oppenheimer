import { Duration, Time } from '@oppenheimer/backend-core';
import type {
  WeatherForecast,
  WeatherInstant,
  WeatherInterval,
} from './domain/places/weather-forecast.policy';
import type { WorldWeatherPlace } from './domain/places/weather-place.policy';
import { promptText } from './domain/tools/bot-prompt-text.policy';

const HOUR = Duration.hours(1).toMilliseconds();

/** A feed that is not what the provider publishes: its shape changed, or the body is not the feed. */
export class WorldWeatherUnreadableError extends Error {}

type Json = Record<string, unknown>;

function record(value: unknown): Json {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Json)
    : {};
}

function list(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

const text = (value: unknown): string | null =>
  typeof value === 'string' && value.trim() !== '' ? value : null;

const number = (value: unknown): number | null =>
  typeof value === 'number' && Number.isFinite(value) ? value : null;

function instantOf(value: unknown): Date | null {
  const raw = text(value);
  const at = raw ? new Date(raw) : null;
  return at && !Number.isNaN(at.getTime()) ? at : null;
}

/**
 * Reads the two feeds `weather_forecast` uses outside Spain. Their
 * conventions, as each provider documents them (checked 2026-11-29; the
 * fixtures in `__tests__/world-weather-feeds.spec-support.ts` are that day's
 * answers):
 *
 * - **The place** is Open-Meteo's geocoding search
 *   (`geocoding-api.open-meteo.com/v1/search`, GeoNames data): each result's
 *   name, first-level region (`admin1`), country, coordinates, population
 *   and IANA `timezone`. Results the gazetteer could not place on a clock
 *   are dropped: a window cannot be read without one.
 * - **The forecast** is MET Norway's Locationforecast 2.0 (`complete`). Each
 *   `timeseries` entry is an instant in UTC; `instant.details` holds the
 *   values for that instant (`air_temperature`, °C), and `next_1_hours`
 *   holds what is forecast from that instant to the next hour
 *   (`precipitation_amount`, mm; `probability_of_precipitation`, %, only
 *   where MET has it). Only the entries with a `next_1_hours` are hourly;
 *   later ones step by six hours and are not read. `properties.meta.updated_at`
 *   is when the forecast was made. MET's gust (`wind_speed_of_gust`) is an
 *   instant value, not an hour's strongest, and only for some areas, so it
 *   is not read: gusts read as unavailable rather than as something else.
 */
export class WorldWeatherMapper {
  static toPlaces(body: unknown): WorldWeatherPlace[] {
    const places: WorldWeatherPlace[] = [];
    for (const item of list(record(body).results)) {
      const result = record(item);
      const id = number(result.id);
      const name = text(result.name);
      const country = text(result.country) ?? text(result.country_code);
      const latitude = number(result.latitude);
      const longitude = number(result.longitude);
      const timeZone = text(result.timezone);
      if (id === null || !name || !country || latitude === null || longitude === null) continue;
      if (!timeZone) continue;
      places.push({
        source: 'world',
        id: String(id),
        name,
        names: [name],
        postcodes: list(result.postcodes).filter(
          (code): code is string => typeof code === 'string',
        ),
        area: text(result.admin1),
        country,
        countryCode: text(result.country_code),
        latitude,
        longitude,
        timeZone,
        population: number(result.population),
      });
    }
    return places;
  }

  static toForecast(body: unknown): WeatherForecast {
    const properties = record(record(body).properties);
    const issuedAt = instantOf(record(properties.meta).updated_at);
    if (!issuedAt)
      throw new WorldWeatherUnreadableError(promptText('weather/tools.world-no-issue-time'));
    const temperature: WeatherInstant[] = [];
    const precipitation: WeatherInterval[] = [];
    const precipitationProbability: WeatherInterval[] = [];
    for (const entry of list(properties.timeseries)) {
      const item = record(entry);
      const at = instantOf(item.time);
      const data = record(item.data);
      const nextHour = data.next_1_hours === undefined ? null : record(data.next_1_hours);
      if (!at || !nextHour) continue;
      const end = Time.fromDate(at).add(Duration.hours(1)).toDate();
      const hour = record(nextHour.details);
      temperature.push({ at, value: number(record(record(data.instant).details).air_temperature) });
      precipitation.push({ start: at, end, value: number(hour.precipitation_amount) });
      const probability = number(hour.probability_of_precipitation);
      if (probability !== null) {
        precipitationProbability.push({ start: at, end, value: probability });
      }
    }
    const times = temperature.map((item) => item.at.getTime());
    return {
      issuedAt,
      coverage:
        times.length > 0
          ? { start: new Date(Math.min(...times)), end: new Date(Math.max(...times) + HOUR) }
          : null,
      temperature,
      precipitation,
      gust: [],
      precipitationProbability,
    };
  }
}
