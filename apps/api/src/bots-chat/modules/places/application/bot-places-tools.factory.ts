import { Inject, Injectable } from '@nestjs/common';
import { Clock } from '@oppenheimer/backend-core';
import { type OrganizationId, PLACES_FREE_CALLS, type PlacesSku } from '@oppenheimer/shared';
import type { BotStepCauseCode } from '@oppenheimer/shared/schemas/bot-step-cause';
import { calendarDayIn } from '@oppenheimer/shared/time';
import { z } from 'zod';
import type {
  TurnCredential,
  TurnCredentialsPort,
} from '../../../../bots/application/model-access/turn-credentials.port';
import { TURN_CREDENTIALS } from '../../../../bots/bots.di-tokens';
import {
  type BotToolAnswer,
  type BotToolArea,
  type BotToolDefinition,
  defineBotTool,
  notDone,
} from '../../../application/tools/bot-tool.factory';
import { causeOf } from '../../../domain/messages/bot-step-cause.policy';
import { promptText } from '../../../domain/tools/bot-prompt-text.policy';
import { fenceUntrusted } from '../../../domain/tools/bot-tool-text.policy';
import type { PlacesUsageRepositoryPort } from '../database/places-usage.repository.port';
import {
  type DayHours,
  type DayRange,
  hoursOn,
  isLocalDate,
  placeToday,
} from '../domain/place-hours.policy';
import { placesBillingMonthOf, placesSkuOf } from '../domain/places-usage.policy';
import {
  PLACES_SEARCH_RESULTS,
  type PlaceCandidate,
  type PlaceDetails,
  type PlaceSearch,
  type PlacesPort,
  PlacesUnavailableError,
} from '../infrastructure/places.port';
import { PLACES, PLACES_USAGE_REPOSITORY } from '../places.di-tokens';

/** Searches one turn may make: a first try and a narrower one or two. */
export const PLACE_SEARCHES_PER_TURN = 4;
/** Places one turn may look up: the branch, and a neighbour or two to compare. */
export const PLACE_LOOKUPS_PER_TURN = 4;
/** The widest circle a shared location biases a search to, as Google allows it. */
const RADIUS_MAX_METERS = 50_000;
/** The narrowest circle a shared location biases a search to. */
const RADIUS_MIN_METERS = 100;
/** The circle a shared location biases a search to when the call names none. */
const RADIUS_DEFAULT_METERS = 2_000;

/** What each kind of call is refused with once the month's free calls of that kind are used up: the model's words, and what ran out. */
const USED_UP = {
  text_search_pro: { words: 'web/tools-places.free-searches-used-up', cause: 'freeSearchesUsed' },
  place_details_pro: { words: 'web/tools-places.free-lookups-used-up', cause: 'freeLookupsUsed' },
  place_details_enterprise: {
    words: 'web/tools-places.free-hours-used-up',
    cause: 'freeHoursUsed',
  },
} as const satisfies Record<PlacesSku, { words: string; cause: BotStepCauseCode }>;

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

const near = z
  .discriminatedUnion('kind', [
    z.object({
      kind: z.literal('area'),
      area: z
        .string()
        .trim()
        .min(1)
        .max(200)
        .describe(promptText('web/tools-places.places-search-near-area')),
    }),
    z.object({
      kind: z.literal('shared_location'),
      latitude: z.number().min(-90).max(90),
      longitude: z.number().min(-180).max(180),
      radiusMeters: z
        .number()
        .int()
        .min(RADIUS_MIN_METERS)
        .max(RADIUS_MAX_METERS)
        .default(RADIUS_DEFAULT_METERS)
        .describe(
          promptText('web/tools-places.places-search-near-radius', {
            radiusMin: RADIUS_MIN_METERS.toLocaleString('en'),
            radiusMax: RADIUS_MAX_METERS.toLocaleString('en'),
            radiusDefault: RADIUS_DEFAULT_METERS.toLocaleString('en'),
          }),
        ),
    }),
  ])
  .optional()
  .describe(promptText('web/tools-places.places-search-near'));

const languageCode = z
  .string()
  .regex(/^[a-z]{2,3}(-[A-Za-z]{2,4})?$/)
  .optional()
  .describe(promptText('web/tools-places.places-search-language'));

/**
 * Local businesses, read-only, on Google Places (New) with the workspace's
 * own key (Settings → Model providers): `places_search` finds
 * the candidates for a name, with the addresses that tell branches of one
 * name apart and no hours, and `place_details` reads the one branch the
 * turn settled on, its hours on one local date included. The two steps are
 * the point: hours are what Google bills most for, and the hours of the
 * wrong branch are a wrong answer that reads as a right one.
 *
 * Where to look is only what the person said (an area they named, or a
 * point they shared); there is no device location to fall back on. What
 * comes back keeps three schedules apart: the place's own hours, the hours
 * Google typed for a kind of service there (`PICKUP`…), and a named service
 * the person asked about, whose hours are unknown here and are for the
 * service's own page to say.
 */
@Injectable()
export class BotPlacesToolsFactory implements BotToolArea {
  /** Where Settings → Permissions lists these tools. */
  readonly group = 'web' as const;

  constructor(
    @Inject(PLACES) private readonly places: PlacesPort,
    @Inject(TURN_CREDENTIALS) private readonly credentials: TurnCredentialsPort,
    @Inject(PLACES_USAGE_REPOSITORY) private readonly usage: PlacesUsageRepositoryPort,
    private readonly clock: Clock,
  ) {}

  /**
   * Counts the call against the workspace's free Google Places calls for
   * the month: null when it was counted, or the call's answer when the month's
   * free calls of that kind are used up (the refusal the model reads, and why
   * for the person's chat), so the call is never sent and Google never bills the workspace for it.
   */
  private async freeCallRefused(
    organizationId: OrganizationId,
    sku: PlacesSku,
    timeZone: string,
    now: Date,
  ): Promise<BotToolAnswer | null> {
    const billing = placesBillingMonthOf(now);
    const free = PLACES_FREE_CALLS[sku];
    if (await this.usage.reserve(organizationId, billing.firstDay, sku, free)) return null;
    const resetsOn = calendarDayIn(billing.resetsAt, timeZone);
    const { words, cause } = USED_UP[sku];
    return notDone(
      promptText(words, { month: billing.month, free: String(free), resetsOn }),
      causeOf(cause, { day: billing.resetsAt.toISOString() }),
    );
  }

  /**
   * The workspace's Google Places key (Settings → Model providers), opened for
   * one call, or null when it has none: the tools then say so and spend nothing.
   */
  private async keyOf(organizationId: OrganizationId, now: Date): Promise<TurnCredential | null> {
    if (!(await this.credentials.has(organizationId, 'google_places'))) return null;
    return this.credentials.forTurn(organizationId, 'google_places', now);
  }

  definitions(): readonly BotToolDefinition[] {
    return [
      defineBotTool({
        name: 'places_search',
        readOnly: true,
        scope: 'bots:write',
        description: promptText('web/tools-places.places-search', {
          searchesPerTurn: String(PLACE_SEARCHES_PER_TURN),
          searchResults: String(PLACES_SEARCH_RESULTS),
        }),
        input: z.object({
          query: z
            .string()
            .trim()
            .min(1)
            .max(200)
            .describe(promptText('web/tools-places.places-search-query')),
          near,
          languageCode,
        }),
        run: async (input, context, signal) => {
          const askedAt = this.clock.now().toDate();
          const access = await this.keyOf(context.organizationId, askedAt);
          if (!access) return notDone(promptText('web/tools-places.not-configured'), NO_KEY);
          if (!context.budget.take('places_search', PLACE_SEARCHES_PER_TURN)) {
            return notDone(
              promptText('web/tools-places.searches-refused-turn-has', {
                searchesPerTurn: String(PLACE_SEARCHES_PER_TURN),
              }),
              causeOf('placeSearchesSpent', { max: String(PLACE_SEARCHES_PER_TURN) }),
            );
          }
          const refused = await this.freeCallRefused(
            context.organizationId,
            placesSkuOf({ kind: 'search' }),
            context.timeZone,
            askedAt,
          );
          if (refused) return refused;
          const { search, line } = searchOf(input);
          let found: PlaceCandidate[];
          try {
            found = await this.places.search(access, search, signal);
          } catch (error) {
            return failed(error);
          }
          return [line, ...candidatesText(found)].join('\n');
        },
      }),
      defineBotTool({
        name: 'place_details',
        readOnly: true,
        scope: 'bots:write',
        description: promptText('web/tools-places.place-details', {
          lookupsPerTurn: String(PLACE_LOOKUPS_PER_TURN),
        }),
        input: z.object({
          placeId: z
            .string()
            .trim()
            .min(1)
            .max(300)
            .regex(/^[A-Za-z0-9_-]+$/)
            .describe(promptText('web/tools-places.place-details-place-id')),
          date: z
            .string()
            .refine(isLocalDate, 'A date written YYYY-MM-DD.')
            .optional()
            .describe(promptText('web/tools-places.place-details-date')),
          hours: z
            .boolean()
            .default(true)
            .describe(promptText('web/tools-places.place-details-hours')),
          service: z
            .string()
            .trim()
            .min(1)
            .max(120)
            .optional()
            .describe(promptText('web/tools-places.place-details-service')),
          languageCode,
        }),
        run: async (input, context, signal) => {
          const askedAt = this.clock.now().toDate();
          const access = await this.keyOf(context.organizationId, askedAt);
          if (!access) return notDone(promptText('web/tools-places.not-configured'), NO_KEY);
          if (!context.budget.take('place_details', PLACE_LOOKUPS_PER_TURN)) {
            return notDone(
              promptText('web/tools-places.lookups-refused-turn-has', {
                lookupsPerTurn: String(PLACE_LOOKUPS_PER_TURN),
              }),
              causeOf('placeLookupsSpent', { max: String(PLACE_LOOKUPS_PER_TURN) }),
            );
          }
          const refused = await this.freeCallRefused(
            context.organizationId,
            placesSkuOf({ kind: 'details', hours: input.hours }),
            context.timeZone,
            askedAt,
          );
          if (refused) return refused;
          let place: PlaceDetails | null;
          try {
            place = await this.places.details(
              access,
              input.placeId,
              {
                hours: input.hours,
                ...(input.languageCode ? { languageCode: input.languageCode } : {}),
              },
              signal,
            );
          } catch (error) {
            return failed(error);
          }
          if (!place)
            return notDone(
              promptText('web/tools-places.not-found', { placeId: input.placeId }),
              causeOf('placeNotFound'),
            );
          // After Google's answer: when the hours were read is what the person is told.
          const now = this.clock.now().toDate();
          const date = input.date ?? placeToday(now, place.utcOffsetMinutes, context.timeZone);
          const today = placeToday(now, place.utcOffsetMinutes, context.timeZone);
          return detailsText(place, {
            date,
            today,
            hours: input.hours,
            service: input.service ?? null,
            lookedUpAt: now.toISOString(),
          });
        },
      }),
    ];
  }
}

/** Why no place was asked for, when the workspace has no Google key. */
const NO_KEY = causeOf('placesNoKey');

/** A Google failure in words; a rate limit is not one, and passes through as `BOTS_052`. */
function failed(error: unknown): BotToolAnswer {
  if (!(error instanceof PlacesUnavailableError)) throw error;
  return notDone(promptText('web/tools-places.failed', { reason: error.message }), error.message);
}

/**
 * Where a search looks, decided once: the request Google is sent and the
 * line that tells the model where it looked come from the same branch.
 */
function searchOf(input: {
  query: string;
  near?:
    | { kind: 'area'; area: string }
    | { kind: 'shared_location'; latitude: number; longitude: number; radiusMeters: number };
  languageCode?: string;
}): { search: PlaceSearch; line: string } {
  const language = input.languageCode ? { languageCode: input.languageCode } : {};
  const near = input.near;
  if (near?.kind === 'area') {
    return {
      search: { textQuery: `${input.query} in ${near.area}`, near: null, ...language },
      line: promptText('web/tools-places.searched-in-area', {
        query: input.query,
        area: near.area,
      }),
    };
  }
  if (near?.kind === 'shared_location') {
    const { latitude, longitude, radiusMeters } = near;
    return {
      search: { textQuery: input.query, near: { latitude, longitude, radiusMeters }, ...language },
      line: promptText('web/tools-places.searched-near-shared', {
        query: input.query,
        radiusMeters: String(radiusMeters),
        latitude: String(latitude),
        longitude: String(longitude),
      }),
    };
  }
  return {
    search: { textQuery: input.query, near: null, ...language },
    line: promptText('web/tools-places.searched', { query: input.query }),
  };
}

/** The results, fenced, then what a name several of them share means. */
function candidatesText(found: readonly PlaceCandidate[]): string[] {
  if (found.length === 0) return [promptText('web/tools-places.found-none')];
  const lines = found.map(
    (place, index) =>
      `${index + 1}. ${place.name}: ${place.address ?? 'no address'}; place ID ${place.placeId}${place.mapsUri ? `; ${place.mapsUri}` : ''}`,
  );
  const byName = new Map<string, number>();
  for (const place of found) {
    const key = nameKey(place.name);
    byName.set(key, (byName.get(key) ?? 0) + 1);
  }
  const shared = found.filter(
    (place, index) =>
      (byName.get(nameKey(place.name)) ?? 0) > 1 &&
      found.findIndex((other) => nameKey(other.name) === nameKey(place.name)) === index,
  );
  return [
    promptText('web/tools-places.results-below-data'),
    fenceUntrusted('places', lines.join('\n')),
    ...shared.map((place) =>
      promptText('web/tools-places.same-name', {
        count: String(byName.get(nameKey(place.name))),
        name: place.name,
      }),
    ),
    promptText('web/tools-places.resolve-first'),
  ];
}

/** Two names are one name when they differ only in case, accents and spacing. */
function nameKey(name: string): string {
  return name
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLocaleLowerCase('en')
    .replace(/\s+/g, ' ')
    .trim();
}

function detailsText(
  place: PlaceDetails,
  asked: {
    date: string;
    today: string;
    hours: boolean;
    service: string | null;
    lookedUpAt: string;
  },
): string {
  const facts = [
    `${place.name} (place ID ${place.placeId})`,
    `Address: ${place.address ?? 'unknown'}`,
    ...(place.mapsUri ? [`Google Maps: ${place.mapsUri}`] : []),
    ...(place.primaryType ? [`Type: ${place.primaryType}`] : []),
  ];
  const lines = [
    promptText('web/tools-places.details-below-data'),
    fenceUntrusted('place', facts.join('\n')),
  ];
  if (place.businessStatus === 'CLOSED_TEMPORARILY') {
    lines.push(promptText('web/tools-places.status-closed-temporarily'));
  } else if (place.businessStatus === 'CLOSED_PERMANENTLY') {
    lines.push(promptText('web/tools-places.status-closed-permanently'));
  }
  if (!asked.hours) lines.push(promptText('web/tools-places.hours-not-asked'));
  else lines.push(...hoursLines(place, asked.date, asked.today));
  if (asked.service) {
    lines.push(promptText('web/tools-places.service-unknown', { service: asked.service }));
  }
  lines.push(
    promptText('web/tools-places.source', { lookedUpAt: asked.lookedUpAt, placeId: place.placeId }),
  );
  return lines.join('\n');
}

/**
 * The place's own hours on the date, then each typed schedule on the same
 * date, apart: a typed schedule is listed even when the place's own hours
 * are unknown, since it stands on its own.
 */
function hoursLines(place: PlaceDetails, date: string, today: string): string[] {
  const day = hoursOn(place, date, today);
  const weekday = WEEKDAYS[day.weekday];
  const ranges = rangesText(day);
  const lines: string[] = [];
  if (day.basis === 'none') lines.push(promptText('web/tools-places.hours-none'));
  else if (day.basis === 'current') {
    lines.push(promptText('web/tools-places.hours-on-current', { date, weekday, ranges }));
    if (day.special) lines.push(promptText('web/tools-places.hours-on-special', { date, weekday }));
  } else {
    lines.push(promptText('web/tools-places.hours-on-regular', { date, weekday, ranges }));
  }
  const week = place.regular?.weekdayDescriptions ?? [];
  if (week.length > 0) {
    lines.push(
      promptText('web/tools-places.usual-week'),
      fenceUntrusted('weekly_hours', week.join('\n')),
    );
  }
  for (const typed of place.typed) {
    const typedDay = hoursOn(typed, date, today);
    if (typedDay.basis === 'none') continue;
    const slots = { type: typed.type, date, weekday, ranges: rangesText(typedDay) };
    if (typedDay.basis === 'regular') {
      lines.push(promptText('web/tools-places.typed-hours-regular', slots));
      continue;
    }
    lines.push(
      promptText('web/tools-places.typed-hours', { type: slots.type, date, ranges: slots.ranges }),
    );
    if (typedDay.special) {
      lines.push(
        promptText('web/tools-places.typed-hours-special', { type: typed.type, date, weekday }),
      );
    }
  }
  return lines;
}

function rangesText(day: DayHours): string {
  if (day.ranges.length === 0) return promptText('web/tools-places.closed-all-day');
  return day.ranges.map(rangeText).join(', ');
}

function rangeText(range: DayRange): string {
  if (range.closes === null && range.closesNextDay) {
    return promptText('web/tools-places.open-past-midnight', { opens: range.opens });
  }
  if (range.closes === null) return promptText('web/tools-places.open-around-the-clock');
  if (range.fromDayBefore) {
    return promptText('web/tools-places.from-night-before', { closes: range.closes });
  }
  return `${range.opens}–${range.closes}${range.closesNextDay ? ' (next day)' : ''}`;
}
