import { Injectable, Logger, Optional } from '@nestjs/common';
import { CacheService, cacheKey } from '@oppenheimer/backend-cache';
import {
  Duration,
  loggedError,
  UpstreamLimiter,
  upstreamRateLimitOf,
} from '@oppenheimer/backend-core';
import { promptText } from '../../../domain/tools/bot-prompt-text.policy';
import { BotsChatWeatherRateLimitedError } from '../application/places-errors.factory';
import type { WeatherWarnings } from '../domain/weather-forecast.policy';
import type { WorldWeatherPlace } from '../domain/weather-place.policy';
import type {
  WeatherForecastPort,
  WeatherForecastRead,
  WeatherLocatorPort,
  WeatherPlaceLookup,
} from './weather-forecast.port';
import { fetchWeatherBytes, readWeatherThrough, WeatherFetchError } from './weather-http.util';
import { WorldWeatherMapper, WorldWeatherUnreadableError } from './world-weather.mapper';

const GEOCODING = 'https://geocoding-api.open-meteo.com/v1/search';
const FORECAST = 'https://api.met.no/weatherapi/locationforecast/2.0/complete';
/** MET Norway refuses requests that do not name the application making them. */
const USER_AGENT = 'Oppenheimer weather_forecast';
/** The languages a name is looked up in: the console's, so either's place names are found. */
const LOOKUP_LANGUAGES = ['en', 'es'] as const;
/** Candidates one lookup asks for: enough to see that a name is several places. */
const LOOKUP_COUNT = 10;
/** A place's candidates change rarely; MET Norway's forecast is valid about half an hour (its `Expires`). */
const LOOKUP_TTL_SECONDS = Duration.days(1).toSeconds();
const FORECAST_TTL_SECONDS = 1_800;

/**
 * Open-Meteo's free geocoding counts per client address: 600 calls a minute,
 * 5 000 an hour, 10 000 a day, refused with a 429 whose body says which. The
 * limiter keeps the minute under 500 (a lookup is two calls, one per language). MET Norway's Locationforecast asks
 * for at most 20 calls a second per application and a `User-Agent` naming
 * it, and answers 429 (throttled) or 403 (not identified). One call costs
 * one lookup and one forecast, both cached; four in flight per process.
 * A refusal for rate pauses that provider's one bucket and answers
 * `BOTS_053`, which the bot reads as a wait.
 */
const LIMITS = { maxInFlight: 4, maxQueued: 20, maxWaitMs: 5_000 };
const BUCKET = 'client';

/**
 * Weather anywhere outside Spain: the place from Open-Meteo's geocoding
 * (GeoNames data) and the forecast from MET Norway (CC BY 4.0). No official
 * warnings source is connected outside Spain yet, so warnings are always
 * unavailable here, said as such and never as none.
 */
@Injectable()
export class WorldWeatherGateway
  implements WeatherForecastPort<WorldWeatherPlace>, WeatherLocatorPort
{
  private readonly logger = new Logger(WorldWeatherGateway.name);
  private readonly geocoding: UpstreamLimiter;
  private readonly met: UpstreamLimiter;

  constructor(@Optional() private readonly cache?: CacheService) {
    this.geocoding = new UpstreamLimiter('Open-Meteo', BotsChatWeatherRateLimitedError, cache, {
      ...LIMITS,
      budget: { units: 500, windowMs: 60_000 },
    });
    this.met = new UpstreamLimiter('MET Norway', BotsChatWeatherRateLimitedError, cache, LIMITS);
  }

  /**
   * The places a name may be, asked in English and in Spanish: the gazetteer
   * matches names in the language it is asked in, so "Burdeos" finds
   * Bordeaux only in Spanish and "Lisbon" Lisbon only in English. The two
   * answers are merged by id, each place named as English names it when
   * both found it. One failing fails the lookup: the other alone could name
   * the wrong town.
   */
  async locate(location: string, signal: AbortSignal): Promise<WeatherPlaceLookup> {
    const answers = await Promise.allSettled(
      LOOKUP_LANGUAGES.map(async (language) => {
        const url = `${GEOCODING}?${new URLSearchParams({
          name: location.trim(),
          count: String(LOOKUP_COUNT),
          language,
          format: 'json',
        })}`;
        const body = await this.read(this.geocoding, 'Open-Meteo', url, LOOKUP_TTL_SECONDS, signal);
        return WorldWeatherMapper.toPlaces(body);
      }),
    );
    const limited = answers.find(
      (answer) => answer.status === 'rejected' && upstreamRateLimitOf(answer.reason),
    );
    if (limited?.status === 'rejected') throw limited.reason;
    // Half an answer is no answer: with Spanish down, "Burdeos" is only the Philippine town.
    const failed = answers.find((answer) => answer.status === 'rejected');
    if (failed?.status === 'rejected')
      return { kind: 'failed', reason: this.reasonOf(failed.reason) };
    const found = answers.flatMap((answer) => (answer.status === 'fulfilled' ? answer.value : []));
    return {
      kind: 'found',
      places: firstOfEach(found),
    };
  }

  async forecast(place: WorldWeatherPlace, signal: AbortSignal): Promise<WeatherForecastRead> {
    // MET Norway asks for at most four decimals, so nearby calls share its cache.
    const url = `${FORECAST}?lat=${place.latitude.toFixed(4)}&lon=${place.longitude.toFixed(4)}`;
    try {
      const body = await this.read(this.met, 'MET Norway', url, FORECAST_TTL_SECONDS, signal);
      return { kind: 'forecast', forecast: WorldWeatherMapper.toForecast(body) };
    } catch (error) {
      return { kind: 'failed', reason: this.reasonOf(error) };
    }
  }

  async warnings(place: WorldWeatherPlace): Promise<WeatherWarnings> {
    return {
      kind: 'unavailable',
      reason: promptText('weather/tools.warnings-not-connected', { country: place.country }),
    };
  }

  /** A provider's JSON, from the cache or the provider. A rate limit is thrown; any other failure is an error. */
  private read(
    limiter: UpstreamLimiter,
    provider: string,
    url: string,
    ttlSeconds: number,
    signal: AbortSignal,
  ): Promise<unknown> {
    const load = async (loadSignal?: AbortSignal) => {
      const bytes = await fetchWeatherBytes(
        limiter,
        BUCKET,
        provider,
        url,
        { 'user-agent': USER_AGENT, accept: 'application/json' },
        loadSignal,
      );
      try {
        return JSON.parse(new TextDecoder().decode(bytes)) as unknown;
      } catch (error) {
        throw new WorldWeatherUnreadableError(
          promptText('weather/tools.world-unreadable', { provider }),
          { cause: error },
        );
      }
    };
    return readWeatherThrough(
      this.cache,
      cacheKey<unknown>('weather:world', url),
      ttlSeconds,
      load,
      signal,
    );
  }

  /** In words for the model; a rate limit is rethrown for the tool to answer as a wait. */
  private reasonOf(error: unknown): string {
    if (upstreamRateLimitOf(error)) throw error;
    if (error instanceof WorldWeatherUnreadableError || error instanceof WeatherFetchError) {
      return error.message;
    }
    this.logger.warn({
      message: 'A weather provider could not be reached',
      error: loggedError(error),
    });
    return promptText('weather/tools.world-unreachable');
  }
}

/**
 * One entry per place, as the first language named it (English names win,
 * Spanish ones fill in), keeping every name it was found by.
 */
function firstOfEach(places: readonly WorldWeatherPlace[]): WorldWeatherPlace[] {
  const byId = new Map<string, WorldWeatherPlace>();
  for (const place of places) {
    const seen = byId.get(place.id);
    byId.set(
      place.id,
      seen ? { ...seen, names: [...new Set([...seen.names, ...place.names])] } : place,
    );
  }
  return [...byId.values()];
}
