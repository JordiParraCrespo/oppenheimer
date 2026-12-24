import type {
  PlaceHours,
  PlacePeriod,
  PlaceTime,
  PlaceTypedHours,
} from '../domain/places/place-hours.policy';
import type { PlaceCandidate, PlaceDetails } from './places.port';

/**
 * Google Places (New) answers, narrowed once into the port's shapes. Anything
 * missing or malformed reads as absent, never as a guess: a period without a
 * readable opening is dropped, not given midnight.
 */

type Json = Record<string, unknown>;

function recordOf(value: unknown): Json {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Json) : {};
}

function stringOf(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null;
}

function intOf(value: unknown): number | null {
  return typeof value === 'number' && Number.isInteger(value) ? value : null;
}

function arrayOf(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

/** Google's `{ year, month, day }` as `YYYY-MM-DD`, or null. */
function dateOf(value: unknown): string | null {
  const date = recordOf(value);
  const [year, month, day] = [intOf(date.year), intOf(date.month), intOf(date.day)];
  if (year === null || month === null || day === null) return null;
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function timeOf(value: unknown): PlaceTime | null {
  const point = recordOf(value);
  const day = intOf(point.day);
  if (day === null || day < 0 || day > 6) return null;
  const hour = intOf(point.hour) ?? 0;
  const minute = intOf(point.minute) ?? 0;
  if (hour < 0 || hour > 24 || minute < 0 || minute > 59) return null;
  return { day, hour, minute, date: dateOf(point.date) };
}

function hoursOf(value: unknown): PlaceHours | null {
  if (!value || typeof value !== 'object') return null;
  const hours = recordOf(value);
  const periods = arrayOf(hours.periods).flatMap((item): PlacePeriod[] => {
    const period = recordOf(item);
    const open = timeOf(period.open);
    if (!open) return [];
    return [{ open, close: period.close ? timeOf(period.close) : null }];
  });
  return {
    periods,
    weekdayDescriptions: arrayOf(hours.weekdayDescriptions).flatMap((line) =>
      typeof line === 'string' ? [line] : [],
    ),
    specialDays: arrayOf(hours.specialDays).flatMap((item) => {
      const date = dateOf(recordOf(item).date);
      return date ? [date] : [];
    }),
  };
}

function typedHoursOf(regular: unknown, current: unknown): PlaceTypedHours[] {
  const byType = new Map<string, PlaceTypedHours>();
  const take = (items: unknown, which: 'regular' | 'current') => {
    for (const item of arrayOf(items)) {
      const type = stringOf(recordOf(item).secondaryHoursType);
      if (!type) continue;
      const entry = byType.get(type) ?? { type, regular: null, current: null };
      entry[which] = hoursOf(item);
      byType.set(type, entry);
    }
  };
  take(regular, 'regular');
  take(current, 'current');
  return [...byType.values()];
}

/** One place of a search's answer, or null when it has no id. */
export function placeCandidateOf(value: unknown): PlaceCandidate | null {
  const place = recordOf(value);
  const placeId = stringOf(place.id);
  if (!placeId) return null;
  return {
    placeId,
    name: stringOf(recordOf(place.displayName).text) ?? placeId,
    address: stringOf(place.formattedAddress),
    mapsUri: stringOf(place.googleMapsUri),
    primaryType: stringOf(place.primaryType),
  };
}

/** A search's answer: `{ places: [...] }`, empty when Google found nothing. */
export function placeCandidatesOf(body: unknown): PlaceCandidate[] {
  return arrayOf(recordOf(body).places).flatMap((place) => {
    const candidate = placeCandidateOf(place);
    return candidate ? [candidate] : [];
  });
}

/** A place's details, or null when the answer carries no id. */
export function placeDetailsOf(body: unknown): PlaceDetails | null {
  const candidate = placeCandidateOf(body);
  if (!candidate) return null;
  const place = recordOf(body);
  return {
    ...candidate,
    businessStatus: stringOf(place.businessStatus),
    utcOffsetMinutes: intOf(place.utcOffsetMinutes),
    regular: hoursOf(place.regularOpeningHours),
    current: hoursOf(place.currentOpeningHours),
    typed: typedHoursOf(place.regularSecondaryOpeningHours, place.currentSecondaryOpeningHours),
  };
}

/** Whether an error body is Google's quota or rate refusal (`RESOURCE_EXHAUSTED`). */
export function isPlacesRateRefusal(errorBody: string): boolean {
  try {
    const status = recordOf(recordOf(JSON.parse(errorBody)).error).status;
    return status === 'RESOURCE_EXHAUSTED';
  } catch {
    return false;
  }
}

/** Google's own sentence from an error body, for the model; null when it has none. */
export function placesErrorMessageOf(errorBody: string): string | null {
  try {
    return stringOf(recordOf(recordOf(JSON.parse(errorBody)).error).message);
  } catch {
    return null;
  }
}
