import type { PlaceHours, PlaceTypedHours } from '../domain/places/place-hours.policy';

/** Results a search returns: enough to see every branch of a name in an area. */
export const PLACES_SEARCH_RESULTS = 5;

/** One place a search found: enough to tell two branches of one name apart. */
export interface PlaceCandidate {
  /** Google's Place ID: the one thing about a place we may keep. */
  placeId: string;
  name: string;
  address: string | null;
  mapsUri: string | null;
  /** Google's primary type (`post_office`, `pharmacy`…), when it has one. */
  primaryType: string | null;
}

/** One place, looked up by its id, with its hours when they were asked for. */
export interface PlaceDetails extends PlaceCandidate {
  /** `OPERATIONAL`, `CLOSED_TEMPORARILY`, `CLOSED_PERMANENTLY`. */
  businessStatus: string | null;
  utcOffsetMinutes: number | null;
  regular: PlaceHours | null;
  current: PlaceHours | null;
  /** Hours Google typed for one kind of service there, each kept apart. */
  typed: PlaceTypedHours[];
}

/** A text search, biased to a circle only when the person shared where they are. */
export interface PlaceSearch {
  textQuery: string;
  near: { latitude: number; longitude: number; radiusMeters: number } | null;
  languageCode?: string;
}

/** The workspace's own Google Places key (Settings → Model providers), opened for one call. */
export interface PlacesAccess {
  apiKey: string;
}

/** Google did not answer, or answered something we could not read. A rate limit is `BOTS_052` instead. */
export class PlacesUnavailableError extends Error {}

/**
 * Looks local businesses up on Google Places (New), read-only, on the
 * workspace's own key, so Google bills the workspace's project. Searching
 * costs less than a place's details, and hours cost the most, so a caller
 * resolves the branch first and asks hours of that one place only.
 */
export interface PlacesPort {
  search(access: PlacesAccess, search: PlaceSearch, signal: AbortSignal): Promise<PlaceCandidate[]>;
  /** The place, or null when Google knows no place by that id. */
  details(
    access: PlacesAccess,
    placeId: string,
    options: { hours: boolean; languageCode?: string },
    signal: AbortSignal,
  ): Promise<PlaceDetails | null>;
}
