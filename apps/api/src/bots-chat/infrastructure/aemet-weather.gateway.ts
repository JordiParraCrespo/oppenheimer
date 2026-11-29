import { Injectable, Logger, Optional } from '@nestjs/common';
import { CacheService } from '@oppenheimer/backend-cache';
import { UpstreamLimiter, upstreamRateLimitOf } from '@oppenheimer/backend-core';
import { BotErrors } from '../../bots/domain/bots.errors';
import {
  AemetFeedUnreadableError,
  AemetForecastMapper,
  type AemetWarningItem,
} from '../aemet-forecast.mapper';
import { promptText } from '../domain/bot-prompt-text.policy';
import type { WeatherWarning, WeatherWarnings } from '../domain/weather-forecast.policy';
import type { WeatherPlace } from '../domain/weather-place.policy';
import { decodeXmlBytes } from './aemet-xml.util';
import type { WeatherForecastPort, WeatherForecastRead } from './weather-forecast.port';

const ORIGIN = 'https://www.aemet.es';
const TIMEOUT_MS = 10_000;
/** The largest feed read: an hourly forecast is ~25 kB, a region's warnings RSS a few. */
const BODY_MAX_BYTES = 1_000_000;
/** The most CAP warnings one call reads; the rest are listed as not read. */
export const WARNINGS_READ_MAX = 10;
/**
 * The hourly forecast is issued four times a day and a region's warnings
 * change a few times a day; a warning's CAP file is never rewritten (a new
 * one is published with a new name). Cached so a turn that asks about one
 * race several times, or many bots asking about one city, call AEMET once.
 */
const FORECAST_TTL_SECONDS = 600;
const WARNINGS_TTL_SECONDS = 300;
const CAP_TTL_SECONDS = 3_600;

/**
 * AEMET does not publish a limit for these files on www.aemet.es (OpenData's
 * REST API, which needs a key, is metered separately and is not used). All
 * of it is one client, so one bucket: a `429` pauses it on every replica and
 * answers `BOTS_051`, which the bot reads as a wait. One call costs at most
 * 2 + {@link WARNINGS_READ_MAX} requests, most of them cached; four in flight
 * per process, and past twenty waiting a call is refused rather than hung.
 */
const LIMITS = { maxInFlight: 4, maxQueued: 20, maxWaitMs: 5_000 };
const BUCKET = 'www';

class AemetFetchError extends Error {}

/**
 * Spain's official forecast and warnings, from AEMET's public files: the
 * hourly forecast of a municipality and the CAP warnings of its region
 * (`AemetForecastMapper` says what each field means and how that was checked).
 */
@Injectable()
export class AemetWeatherGateway implements WeatherForecastPort {
  readonly provider = 'AEMET';
  private readonly logger = new Logger(AemetWeatherGateway.name);
  private readonly limiter: UpstreamLimiter;

  constructor(@Optional() private readonly cache?: CacheService) {
    this.limiter = new UpstreamLimiter('AEMET', BotErrors.WEATHER_RATE_LIMITED, cache, LIMITS);
  }

  async forecast(place: WeatherPlace, signal: AbortSignal): Promise<WeatherForecastRead> {
    try {
      const xml = await this.read(
        `${ORIGIN}/xml/municipios_h/localidad_h_${place.id}.xml`,
        FORECAST_TTL_SECONDS,
        signal,
      );
      return { kind: 'forecast', forecast: AemetForecastMapper.toForecast(xml, place.timeZone) };
    } catch (error) {
      return { kind: 'failed', reason: this.reasonOf(error) };
    }
  }

  async warnings(place: WeatherPlace, signal: AbortSignal): Promise<WeatherWarnings> {
    let feed: ReturnType<typeof AemetForecastMapper.toWarningsFeed>;
    try {
      const xml = await this.read(
        `${ORIGIN}/documentos_d/eltiempo/prediccion/avisos/rss/CAP_AFAC${place.warningRegion}_RSS.xml`,
        WARNINGS_TTL_SECONDS,
        signal,
      );
      feed = AemetForecastMapper.toWarningsFeed(xml);
    } catch (error) {
      return { kind: 'unavailable', reason: this.reasonOf(error) };
    }
    const mine = feed.items.filter(
      (item) => item.zone.slice(2, 4) === place.provinceCode && item.url.startsWith(`${ORIGIN}/`),
    );
    const read = mine.slice(0, WARNINGS_READ_MAX);
    const outcomes = await Promise.all(read.map((item) => this.warning(item, signal)));
    const warnings: WeatherWarning[] = [];
    const unread = mine.slice(WARNINGS_READ_MAX).map((item) => item.title);
    outcomes.forEach((outcome, index) => {
      if (outcome === 'unread') unread.push(read[index]?.title ?? '');
      else if (outcome) warnings.push(outcome);
    });
    return { kind: 'read', coveredUntil: feed.coveredUntil, warnings, unread };
  }

  /** One CAP warning: in force, not (null), or not read. A rate limit is thrown. */
  private async warning(
    item: AemetWarningItem,
    signal: AbortSignal,
  ): Promise<WeatherWarning | null | 'unread'> {
    try {
      return AemetForecastMapper.toWarning(await this.read(item.url, CAP_TTL_SECONDS, signal));
    } catch (error) {
      if (upstreamRateLimitOf(error)) throw error;
      this.logger.warn({ message: 'An AEMET warning could not be read', url: item.url });
      return 'unread';
    }
  }

  /** A feed's text, from the cache or AEMET. A rate limit is thrown; any other failure is an error. */
  private read(url: string, ttlSeconds: number, signal: AbortSignal): Promise<string> {
    const load = () => this.fetchText(url, signal);
    return this.cache ? this.cache.getOrSet(`weather:aemet:${url}`, ttlSeconds, load) : load();
  }

  private async fetchText(url: string, signal: AbortSignal): Promise<string> {
    const { response } = await this.limiter.exchange(BUCKET, () =>
      fetch(url, {
        headers: { 'user-agent': 'Oppenheimer', accept: 'application/xml, text/xml' },
        redirect: 'error',
        signal: AbortSignal.any([signal, AbortSignal.timeout(TIMEOUT_MS)]),
      }),
    );
    if (!response.ok) throw new AemetFetchError(`AEMET answered ${response.status}.`);
    return decodeXmlBytes(await bodyOf(response));
  }

  /** In words for the model; a rate limit is rethrown for the tool to answer as a wait. */
  private reasonOf(error: unknown): string {
    if (upstreamRateLimitOf(error)) throw error;
    if (error instanceof AemetFeedUnreadableError || error instanceof AemetFetchError) {
      return error.message;
    }
    this.logger.warn({ message: 'AEMET could not be reached', error: String(error) });
    return promptText('weather/tools.aemet-unreachable');
  }
}

/** The body, refused once it passes {@link BODY_MAX_BYTES} while it is read. */
async function bodyOf(response: Response): Promise<Uint8Array> {
  if (!response.body) return new Uint8Array();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of response.body) {
    size += chunk.byteLength;
    if (size > BODY_MAX_BYTES)
      throw new AemetFetchError(promptText('weather/tools.feed-too-large'));
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}
