import { Injectable, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { CacheService } from '@oppenheimer/backend-cache';
import { AppError, type RefusalReader, UpstreamLimiter } from '@oppenheimer/backend-core';
import { BotErrors } from '../../bots/domain/bots.errors';
import {
  isPlacesRateRefusal,
  placeCandidatesOf,
  placeDetailsOf,
  placesErrorMessageOf,
} from './google-places.util';
import {
  type PlaceCandidate,
  type PlaceDetails,
  type PlaceSearch,
  type PlacesPort,
  PlacesUnavailableError,
} from './places.port';

const TIMEOUT_MS = 10_000;
/** Results a search returns: enough to see every branch of a name in an area. */
const SEARCH_RESULTS = 5;

/**
 * Field masks, each the least a step needs, since Google bills by the
 * richest field asked: a search's names, addresses and Maps links (Text
 * Search Pro), a place without hours (Place Details Pro), and hours only for
 * the one branch a turn resolved (Place Details Enterprise).
 */
const SEARCH_FIELDS = [
  'places.id',
  'places.displayName',
  'places.formattedAddress',
  'places.googleMapsUri',
  'places.primaryType',
].join(',');
const PLACE_FIELDS = [
  'id',
  'displayName',
  'formattedAddress',
  'googleMapsUri',
  'primaryType',
  'businessStatus',
  'utcOffsetMinutes',
];
const HOURS_FIELDS = [
  'regularOpeningHours',
  'currentOpeningHours',
  'regularSecondaryOpeningHours',
  'currentSecondaryOpeningHours',
];

/**
 * One deployment key, one Google Cloud project: every call counts against
 * it, so there is one bucket. Google's default quota for Places API (New) is
 * 600 calls a minute per method per project; the budget keeps the two
 * methods together under half of one, so a bot never meets Google's refusal
 * on a default quota. A turn makes at most eight calls
 * (`PLACE_SEARCHES_PER_TURN` and `PLACE_LOOKUPS_PER_TURN`).
 */
const BUCKET = 'project';
const LIMITS = {
  maxInFlight: 4,
  maxQueued: 20,
  maxWaitMs: 5_000,
  budget: { units: 300, windowMs: 60_000 },
};

/**
 * Google Places API (New), read-only, on the deployment's key
 * (`BOTS_GOOGLE_PLACES_KEY`), sent as `X-Goog-Api-Key` with a field mask on
 * every call (`places.googleapis.com/v1`).
 *
 * The rate-limit budget:
 *
 * - **What is counted.** Calls per project, per method; the key is the
 *   project, so every call carries the one bucket `project`.
 * - **The windows.** 600 a minute per method by default (the project's quota
 *   page can lower or raise it); no remaining-calls header.
 * - **How it says stop.** `429` with `{ "error": { "status":
 *   "RESOURCE_EXHAUSTED" } }`, sometimes as a `403` for a spent quota; both
 *   pause the bucket and answer `BOTS_051`, which a bot reads as a wait.
 * - **What a turn costs.** One search and one details call to answer "when
 *   does this shop open", two or three when the first search was ambiguous.
 *
 * Nothing is cached: Google's terms allow keeping a Place ID, not the
 * content, so every answer is read fresh and carries when it was read.
 */
@Injectable()
export class GooglePlacesGateway implements PlacesPort {
  private readonly limiter: UpstreamLimiter;

  constructor(
    private readonly configService: ConfigService,
    @Optional() cache?: CacheService,
  ) {
    this.limiter = new UpstreamLimiter(
      'Google Places',
      BotErrors.PLACES_RATE_LIMITED,
      cache,
      LIMITS,
    );
  }

  isConfigured(): boolean {
    return Boolean(this.apiKey);
  }

  async search(search: PlaceSearch, signal: AbortSignal): Promise<PlaceCandidate[]> {
    const body = await this.call('POST', '/v1/places:searchText', SEARCH_FIELDS, signal, {
      textQuery: search.textQuery,
      pageSize: SEARCH_RESULTS,
      ...(search.languageCode ? { languageCode: search.languageCode } : {}),
      ...(search.near
        ? {
            locationBias: {
              circle: {
                center: { latitude: search.near.latitude, longitude: search.near.longitude },
                radius: search.near.radiusMeters,
              },
            },
          }
        : {}),
    });
    return body === null ? [] : placeCandidatesOf(body);
  }

  async details(
    placeId: string,
    options: { hours: boolean; languageCode?: string },
    signal: AbortSignal,
  ): Promise<PlaceDetails | null> {
    const fields = (options.hours ? [...PLACE_FIELDS, ...HOURS_FIELDS] : PLACE_FIELDS).join(',');
    const query = options.languageCode
      ? `?languageCode=${encodeURIComponent(options.languageCode)}`
      : '';
    const body = await this.call(
      'GET',
      `/v1/places/${encodeURIComponent(placeId)}${query}`,
      fields,
      signal,
    );
    return body === null ? null : placeDetailsOf(body);
  }

  /**
   * Every call to Google, through the limiter. A rate limit passes through as
   * `BOTS_051`; a place Google does not know (`404`, or a malformed id's
   * `400`) is null; anything else is `PlacesUnavailableError`, with Google's
   * own words.
   */
  private async call(
    method: 'GET' | 'POST',
    path: string,
    fieldMask: string,
    signal: AbortSignal,
    body?: unknown,
  ): Promise<unknown> {
    const apiKey = this.apiKey;
    if (!apiKey) throw new PlacesUnavailableError('no Places key');
    let exchanged: { response: Response; errorBody: string | null };
    try {
      exchanged = await this.limiter.exchange(
        BUCKET,
        () =>
          fetch(`${this.baseUrl}${path}`, {
            method,
            headers: {
              'x-goog-api-key': apiKey,
              'x-goog-fieldmask': fieldMask,
              accept: 'application/json',
              'user-agent': 'Oppenheimer',
              ...(body === undefined ? {} : { 'content-type': 'application/json' }),
            },
            body: body === undefined ? undefined : JSON.stringify(body),
            signal: AbortSignal.any([signal, AbortSignal.timeout(TIMEOUT_MS)]),
          }),
        readRateRefusal,
      );
    } catch (error) {
      if (error instanceof AppError) throw error;
      throw new PlacesUnavailableError(
        error instanceof Error
          ? `Google Places unreachable: ${error.message}`
          : 'Google Places unreachable',
      );
    }
    const { response, errorBody } = exchanged;
    if (errorBody !== null) {
      if (response.status === 404 || (response.status === 400 && method === 'GET')) return null;
      const said = placesErrorMessageOf(errorBody);
      throw new PlacesUnavailableError(
        `Google Places answered ${response.status}${said ? `: ${said}` : ''}`,
      );
    }
    try {
      return JSON.parse(await response.text());
    } catch {
      throw new PlacesUnavailableError(`unreadable answer (${response.status})`);
    }
  }

  private get apiKey(): string | undefined {
    return this.configService.get<string>('bots.googlePlacesKey');
  }

  private get baseUrl(): string {
    return (
      this.configService.get<string>('bots.googlePlacesUrl') ?? 'https://places.googleapis.com'
    ).replace(/\/+$/, '');
  }
}

const readRateRefusal: RefusalReader = (errorBody) => ({
  limited: isPlacesRateRefusal(errorBody),
});
