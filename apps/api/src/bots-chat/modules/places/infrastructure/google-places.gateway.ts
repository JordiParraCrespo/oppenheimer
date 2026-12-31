import { createHash } from 'node:crypto';
import { Injectable, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { CacheService } from '@oppenheimer/backend-cache';
import {
  AppError,
  fetchUpstream,
  type RefusalReader,
  UpstreamLimiter,
} from '@oppenheimer/backend-core';
import { BotsChatPlacesRateLimitedError } from '../application/places-errors.factory';
import {
  isPlacesRateRefusal,
  placeCandidatesOf,
  placeDetailsOf,
  placesErrorMessageOf,
} from './google-places.util';
import {
  PLACES_SEARCH_RESULTS,
  type PlaceCandidate,
  type PlaceDetails,
  type PlaceSearch,
  type PlacesAccess,
  type PlacesPort,
  PlacesUnavailableError,
} from './places.port';

const TIMEOUT_MS = 10_000;
/** The largest answer read: ten candidates, or one place with its hours, are a few kilobytes. */
const MAX_ANSWER_BYTES = 4 * 1024 * 1024;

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
 * Each workspace's key is its own Google Cloud project, and every call counts
 * against it, so a key is a bucket of its own (a digest, never the key).
 * Google's default quota for Places API (New) is 600 calls a minute per
 * method per project; the budget keeps the two methods together under half
 * of one, so a bot never meets Google's refusal on a default quota. A turn
 * makes at most eight calls (`PLACE_SEARCHES_PER_TURN` and
 * `PLACE_LOOKUPS_PER_TURN`).
 */
const LIMITS = {
  maxInFlight: 4,
  maxQueued: 20,
  maxWaitMs: 5_000,
  budget: { units: 300, windowMs: 60_000 },
};

/**
 * Google Places API (New), read-only, on the workspace's own key (Settings →
 * Model providers), sent as `X-Goog-Api-Key` with a field mask on every call
 * (`places.googleapis.com/v1`), so Google bills the workspace's project.
 *
 * The rate-limit budget:
 *
 * - **What is counted.** Calls per project, per method; a key is a project,
 *   so every call carries its key's bucket, `key:<digest>`.
 * - **The windows.** 600 a minute per method by default (the project's quota
 *   page can lower or raise it); no remaining-calls header.
 * - **How it says stop.** `429` with `{ "error": { "status":
 *   "RESOURCE_EXHAUSTED" } }`, sometimes as a `403` for a spent quota; both
 *   pause the bucket and answer `BOTS_052`, which a bot reads as a wait.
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
      BotsChatPlacesRateLimitedError,
      cache,
      LIMITS,
    );
  }

  async search(
    access: PlacesAccess,
    search: PlaceSearch,
    signal: AbortSignal,
  ): Promise<PlaceCandidate[]> {
    const body = await this.call(access, 'POST', '/v1/places:searchText', SEARCH_FIELDS, signal, {
      textQuery: search.textQuery,
      pageSize: PLACES_SEARCH_RESULTS,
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
    access: PlacesAccess,
    placeId: string,
    options: { hours: boolean; languageCode?: string },
    signal: AbortSignal,
  ): Promise<PlaceDetails | null> {
    const fields = (options.hours ? [...PLACE_FIELDS, ...HOURS_FIELDS] : PLACE_FIELDS).join(',');
    const query = options.languageCode
      ? `?languageCode=${encodeURIComponent(options.languageCode)}`
      : '';
    const body = await this.call(
      access,
      'GET',
      `/v1/places/${encodeURIComponent(placeId)}${query}`,
      fields,
      signal,
    );
    return body === null ? null : placeDetailsOf(body);
  }

  /**
   * Every call to Google, through the limiter. A rate limit passes through as
   * `BOTS_052`; a place Google does not know (`404`, or a malformed id's
   * `400`) is null; anything else is `PlacesUnavailableError`, with Google's
   * own words.
   */
  private async call(
    { apiKey }: PlacesAccess,
    method: 'GET' | 'POST',
    path: string,
    fieldMask: string,
    signal: AbortSignal,
    body?: unknown,
  ): Promise<unknown> {
    let status: number;
    let text: string;
    let errorBody: string | null;
    try {
      const exchanged = await this.limiter.exchange(
        keyBucket(apiKey),
        () =>
          fetchUpstream(
            `${this.baseUrl}${path}`,
            {
              method,
              headers: {
                'x-goog-api-key': apiKey,
                'x-goog-fieldmask': fieldMask,
                accept: 'application/json',
                'user-agent': 'Oppenheimer',
                ...(body === undefined ? {} : { 'content-type': 'application/json' }),
              },
              body: body === undefined ? undefined : JSON.stringify(body),
            },
            { timeoutMs: TIMEOUT_MS, maxBytes: MAX_ANSWER_BYTES, signal },
          ),
        readRateRefusal,
        1,
        signal,
      );
      status = exchanged.response.status;
      errorBody = exchanged.errorBody;
      text = errorBody ?? (await exchanged.response.text());
    } catch (error) {
      if (error instanceof AppError) throw error;
      throw new PlacesUnavailableError(
        error instanceof Error
          ? `Google Places unreachable: ${error.message}`
          : 'Google Places unreachable',
        { cause: error },
      );
    }
    if (errorBody !== null) {
      const said = placesErrorMessageOf(errorBody);
      // Google answers a malformed id with a 400, and a key it does not know too.
      const malformedId = status === 400 && method === 'GET' && !/\bAPI key\b/i.test(said ?? '');
      if (status === 404 || malformedId) return null;
      throw new PlacesUnavailableError(
        `Google Places answered ${status}${said ? `: ${said}` : ''}`,
      );
    }
    try {
      return JSON.parse(text);
    } catch (error) {
      throw new PlacesUnavailableError(`unreadable answer (${status})`, { cause: error });
    }
  }

  private get baseUrl(): string {
    return (
      this.configService.get<string>('bots.googlePlacesUrl') ?? 'https://places.googleapis.com'
    ).replace(/\/+$/, '');
  }
}

/** A key's bucket: a digest of it, never the key. */
function keyBucket(apiKey: string): string {
  return `key:${createHash('sha256').update(apiKey).digest('hex').slice(0, 16)}`;
}

const readRateRefusal: RefusalReader = (errorBody) => ({
  limited: isPlacesRateRefusal(errorBody),
});
