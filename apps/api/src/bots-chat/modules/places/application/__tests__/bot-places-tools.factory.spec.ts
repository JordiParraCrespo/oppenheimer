import { emptyScope } from '@oppenheimer/backend-authz';
import { FakeClock, Time } from '@oppenheimer/backend-core';
import { turnCredentialsFake } from '../../../../../bots/__tests__/bots-ports.spec-support';
import type { TurnCredentialsPort } from '../../../../../bots/application/model-access/turn-credentials.port';
import type { BotToolContext } from '../../../../application/tools/bot-tool.factory';
import { NO_PERMISSIONS } from '../../../../domain/approvals/bot-tool-permission.policy';
import {
  STEP_OUTCOME_DATA_KEY,
  stepOutcomeOfData,
} from '../../../../domain/messages/bot-step-outcome.policy';
import { BotTurnBudget } from '../../../../domain/turns/bot-turn-budget.policy';
import { placesUsageRepositoryFake } from '../../__tests__/places-ports.spec-support';
import { placeCandidatesOf, placeDetailsOf } from '../../infrastructure/google-places.util';
import {
  type PlaceDetails,
  type PlacesPort,
  PlacesUnavailableError,
} from '../../infrastructure/places.port';
import {
  BotPlacesToolsFactory,
  PLACE_LOOKUPS_PER_TURN,
  PLACE_SEARCHES_PER_TURN,
} from '../bot-places-tools.factory';

const NOW = Time.fromDate(new Date('2026-12-07T09:00:00Z'));
const clock = new FakeClock(NOW);

/**
 * `places_search` and `place_details` as the model reads them, over Google
 * Places answers shaped as Google sends them (synthetic places). What breaks
 * it: two branches of one name listed without the line that says to tell
 * them apart by address; a holiday answered with the weekday's usual hours;
 * generic PICKUP hours, or the shop's, given as a named carrier's; a search
 * biased by a location the person never shared; the source and lookup time
 * dropped. The HTTP, its field masks and its limits are the gateway's spec.
 */
const context = (): BotToolContext => ({
  owner: emptyScope('owner-1', 'org-1'),
  organizationId: 'org-1',
  botId: 'bot-1',
  conversationId: 'bot-1',
  turnId: 'turn-1',
  homeHostId: null,
  timeZone: 'Europe/Madrid',
  permission: 'auto',
  permissions: NO_PERMISSIONS,
  credentialScopes: null,
  budget: new BotTurnBudget(),
  clock: clock,
  approvals: { request: vi.fn() },
});

const signal = new AbortController().signal;

/** Two shops called Mail Boxes Etc. in Barcelona, as `places:searchText` answers. */
const TWO_BRANCHES = {
  places: [
    {
      id: 'ChIJbalmes150',
      displayName: { text: 'Mail Boxes Etc.', languageCode: 'es' },
      formattedAddress: 'Carrer de Balmes, 150, Eixample, 08008 Barcelona',
      googleMapsUri: 'https://maps.google.com/?cid=1001',
      primaryType: 'shipping_service',
    },
    {
      id: 'ChIJverdi12',
      displayName: { text: 'MAIL BOXES ETC.', languageCode: 'es' },
      formattedAddress: 'Carrer de Verdi, 12, Gràcia, 08012 Barcelona',
      googleMapsUri: 'https://maps.google.com/?cid=1002',
      primaryType: 'shipping_service',
    },
  ],
};

const day = (year: number, month: number, dayOfMonth: number) => ({
  year,
  month,
  day: dayOfMonth,
});

/**
 * A pharmacy open 09:00–21:00 Monday to Saturday, whose coming week from
 * Monday 2026-12-07 has Tuesday the 8th (a holiday) at 10:00–14:00, with a
 * generic PICKUP window of its own, as `places/{id}` answers.
 */
const PHARMACY = {
  id: 'ChIJfarmaciasol',
  displayName: { text: 'Farmàcia Sol' },
  formattedAddress: 'Carrer del Sol, 3, Gràcia, 08012 Barcelona',
  googleMapsUri: 'https://maps.google.com/?cid=2001',
  primaryType: 'pharmacy',
  businessStatus: 'OPERATIONAL',
  utcOffsetMinutes: 60,
  regularOpeningHours: {
    periods: [1, 2, 3, 4, 5, 6].map((weekday) => ({
      open: { day: weekday, hour: 9, minute: 0 },
      close: { day: weekday, hour: 21, minute: 0 },
    })),
    weekdayDescriptions: ['Monday: 9:00 AM – 9:00 PM', 'Sunday: Closed'],
  },
  currentOpeningHours: {
    periods: [
      {
        open: { day: 1, hour: 9, minute: 0, date: day(2026, 12, 7) },
        close: { day: 1, hour: 21, minute: 0, date: day(2026, 12, 7) },
      },
      {
        open: { day: 2, hour: 10, minute: 0, date: day(2026, 12, 8) },
        close: { day: 2, hour: 14, minute: 0, date: day(2026, 12, 8) },
      },
    ],
    specialDays: [{ date: day(2026, 12, 8) }],
  },
  regularSecondaryOpeningHours: [
    {
      secondaryHoursType: 'PICKUP',
      periods: [1, 2, 3, 4, 5].map((weekday) => ({
        open: { day: weekday, hour: 10, minute: 0 },
        close: { day: weekday, hour: 19, minute: 0 },
      })),
    },
  ],
};

/** The workspace's Google Places key, as Settings → Model providers holds it. */
const KEY = { apiKey: 'workspace-places-key', keyId: 'key-1' };

function setup(details: PlaceDetails | null = placeDetailsOf(PHARMACY), configured = true) {
  const places = {
    search: vi.fn<PlacesPort['search']>(async () => placeCandidatesOf(TWO_BRANCHES)),
    details: vi.fn<PlacesPort['details']>(async () => details),
  };
  const credentials = {
    has: vi.fn<TurnCredentialsPort['has']>(async () => configured),
    forTurn: vi.fn<TurnCredentialsPort['forTurn']>(async () => KEY),
  };
  const usage = placesUsageRepositoryFake({ reserve: async () => true });
  const [search, lookup] = new BotPlacesToolsFactory(
    places,
    turnCredentialsFake(credentials),
    usage,
    clock,
  ).definitions();
  return { places, credentials, usage, search, lookup };
}

beforeEach(() => {
  // Monday 2026-12-07, 10:00 in Barcelona.
  clock.set(NOW);
});

describe('places_search', () => {
  it('lists two branches of one name with their addresses, and says to tell them apart by address', async () => {
    const { search } = setup();
    const { content } = await search
      .bind(context())
      .run({ query: 'Mail Boxes Etc.', near: { kind: 'area', area: 'Barcelona' } }, { signal });
    expect(content).toContain('Carrer de Balmes, 150');
    expect(content).toContain('place ID ChIJbalmes150');
    expect(content).toContain('Carrer de Verdi, 12');
    expect(content).toContain('place ID ChIJverdi12');
    expect(content).toContain('2 results are called "Mail Boxes Etc."');
    expect(content).toContain('Never pick one by its name.');
    expect(content).not.toContain('09:00');
  });

  it('puts a named area in the query and biases to no point', async () => {
    const { places, search } = setup();
    const { content } = await search
      .bind(context())
      .run(
        { query: 'Mail Boxes Etc.', near: { kind: 'area', area: 'Gràcia, Barcelona' } },
        { signal },
      );
    expect(places.search).toHaveBeenCalledWith(
      KEY,
      { textQuery: 'Mail Boxes Etc. in Gràcia, Barcelona', near: null },
      signal,
    );
    expect(content).toContain('in the area the person named: Gràcia, Barcelona');
  });

  it('biases to a point only when the person shared it, and says whose it is', async () => {
    const { places, search } = setup();
    const { content } = await search.bind(context()).run(
      {
        query: 'Mail Boxes Etc.',
        near: { kind: 'shared_location', latitude: 41.4036, longitude: 2.1589 },
      },
      { signal },
    );
    expect(places.search).toHaveBeenCalledWith(
      KEY,
      {
        textQuery: 'Mail Boxes Etc.',
        near: { latitude: 41.4036, longitude: 2.1589, radiusMeters: 2000 },
      },
      signal,
    );
    expect(content).toContain('of the location the person shared');
  });

  it('refuses a location of any other kind', async () => {
    const { places, search } = setup();
    const result = await search
      .bind(context())
      .run(
        { query: 'Correos', near: { kind: 'device', latitude: 41.4, longitude: 2.1 } },
        { signal },
      );
    expect(result.isError).toBe(true);
    expect(places.search).not.toHaveBeenCalled();
  });

  it(`stops a turn at ${PLACE_SEARCHES_PER_TURN} searches`, async () => {
    const { places, search } = setup();
    const turn = search.bind(context());
    for (let call = 0; call < PLACE_SEARCHES_PER_TURN; call++) {
      await turn.run({ query: 'Correos' }, { signal });
    }
    const over = await turn.run({ query: 'Correos' }, { signal });
    expect(over.content).toContain('the limit');
    expect(stepOutcomeOfData(over.data?.[STEP_OUTCOME_DATA_KEY])?.reason).toContain(
      'searches one turn may make',
    );
    expect(places.search).toHaveBeenCalledTimes(PLACE_SEARCHES_PER_TURN);
  });

  it('sends the bot to web search when the workspace has no key, opening and calling nothing', async () => {
    const { places, credentials, search, lookup } = setup(null, false);
    const { content, data } = await search.bind(context()).run({ query: 'Correos' }, { signal });
    expect(content).toContain('This workspace has no Google Places key');
    expect(content).toContain('Settings → Model providers');
    expect(stepOutcomeOfData(data?.[STEP_OUTCOME_DATA_KEY])?.reason).toBe(
      'No Google Places key is set',
    );
    const details = await lookup.bind(context()).run({ placeId: 'ChIJa' }, { signal });
    expect(details.content).toContain('This workspace has no Google Places key');
    expect(stepOutcomeOfData(details.data?.[STEP_OUTCOME_DATA_KEY])?.reason).toBe(
      'No Google Places key is set',
    );
    expect(credentials.has).toHaveBeenCalledWith('org-1', 'google_places');
    expect(credentials.forTurn).not.toHaveBeenCalled();
    expect(places.search).not.toHaveBeenCalled();
    expect(places.details).not.toHaveBeenCalled();
  });

  it('calls Google on the workspace’s own key, never another workspace’s', async () => {
    const { places, credentials, search } = setup();
    await search.bind(context()).run({ query: 'Correos' }, { signal });
    expect(credentials.forTurn).toHaveBeenCalledWith('org-1', 'google_places', NOW.toDate());
    expect(places.search.mock.calls[0]?.[0]).toBe(KEY);
  });

  it('counts a search against the month’s free searches before calling Google', async () => {
    const { usage, search } = setup();
    await search.bind(context()).run({ query: 'Correos' }, { signal });
    expect(usage.reserve).toHaveBeenCalledWith('org-1', '2026-12-01', 'text_search_pro', 5000);
  });

  it('refuses a search once the month’s free searches are used, never reaching Google', async () => {
    const { places, usage, search } = setup();
    usage.reserve.mockResolvedValueOnce(false);
    const { content, data, isError } = await search
      .bind(context())
      .run({ query: 'Correos' }, { signal });
    expect(isError).toBe(false);
    expect(content).toContain('free Google Places searches for 2026-12 are used up (5000 a month');
    expect(content).toContain('They come back on 2027-01-01.');
    expect(content).toContain('web search');
    expect(places.search).not.toHaveBeenCalled();
    expect(stepOutcomeOfData(data?.[STEP_OUTCOME_DATA_KEY])?.reason).toBe(
      'The free searches for 2026-12 are used up until 2027-01-01',
    );
  });

  // The month turns at midnight in California, which is still the last day of the month in Honolulu.
  it('says the day the free searches come back in the time zone of the turn', async () => {
    const { usage, search } = setup();
    usage.reserve.mockResolvedValueOnce(false);
    const { content } = await search
      .bind({ ...context(), timeZone: 'Pacific/Honolulu' })
      .run({ query: 'Correos' }, { signal });
    expect(content).toContain('They come back on 2026-12-31.');
  });

  it('says a Google failure in words', async () => {
    const { places, search } = setup();
    places.search.mockRejectedValueOnce(new PlacesUnavailableError('Google Places answered 500'));
    const { content, data, isError } = await search
      .bind(context())
      .run({ query: 'Correos' }, { signal });
    expect(isError).toBe(false);
    expect(content).toContain('Failed: Google Places answered 500.');
    expect(stepOutcomeOfData(data?.[STEP_OUTCOME_DATA_KEY])?.reason).toBe(
      'Google Places answered 500',
    );
  });
});

describe('place_details', () => {
  it('gives a holiday its special hours, not the usual weekday’s, with the source and the time', async () => {
    const { places, lookup } = setup();
    const { content } = await lookup
      .bind(context())
      .run({ placeId: 'ChIJfarmaciasol', date: '2026-12-08' }, { signal });
    expect(places.details).toHaveBeenCalledWith(KEY, 'ChIJfarmaciasol', { hours: true }, signal);
    expect(content).toContain(
      'Opening hours on 2026-12-08 (Tuesday), local to the place: 10:00–14:00.',
    );
    expect(content).toContain('2026-12-08 has special hours');
    expect(content).not.toContain('2026-12-08 (Tuesday), local to the place: 09:00–21:00');
    expect(content).toContain(
      'Source: Google Places (Google Maps), looked up 2026-12-07T09:00:00.000Z.',
    );
    expect(content).toContain('Place ID ChIJfarmaciasol');
  });

  it('reads the regular week past the dated days and says special hours are unknown', async () => {
    const { lookup } = setup();
    const { content } = await lookup
      .bind(context())
      .run({ placeId: 'ChIJfarmaciasol', date: '2026-12-15' }, { signal });
    expect(content).toContain('Usual Tuesday hours, local to the place: 09:00–21:00.');
    expect(content).toContain('is unknown');
  });

  it('defaults to today where the place is', async () => {
    const { lookup } = setup();
    const { content } = await lookup
      .bind(context())
      .run({ placeId: 'ChIJfarmaciasol' }, { signal });
    expect(content).toContain('Opening hours on 2026-12-07 (Monday)');
  });

  it('keeps generic PICKUP hours apart and reports a named carrier counter as unknown', async () => {
    const { lookup } = setup();
    const { content } = await lookup
      .bind(context())
      .run(
        { placeId: 'ChIJfarmaciasol', date: '2026-12-07', service: 'the SEUR pickup counter' },
        { signal },
      );
    expect(content).toContain('local to the place: 09:00–21:00');
    expect(content).toContain('usual Monday PICKUP hours at this place, a separate schedule');
    expect(content).toContain(': 10:00–19:00.');
    expect(content).toContain(
      'whether that day’s PICKUP window differs (a holiday) is unknown'.replace('’', "'"),
    );
    expect(content).toContain('not proof of any one carrier');
    expect(content).toContain('the SEUR pickup counter: hours unknown.');
    expect(content).toContain("service's own page");
    expect(content).not.toMatch(/SEUR pickup counter[^.]*\d{2}:\d{2}/);
  });

  it('says a 24/7 place is open 24 hours on a weekday, not closed', async () => {
    const always = { periods: [{ open: { day: 0, hour: 0, minute: 0 } }] };
    const { lookup } = setup(
      placeDetailsOf({ ...PHARMACY, regularOpeningHours: always, currentOpeningHours: always }),
    );
    const { content } = await lookup
      .bind(context())
      .run({ placeId: 'ChIJfarmaciasol', date: '2026-12-08' }, { signal });
    expect(content).toContain('2026-12-08 (Tuesday), local to the place: open 24 hours.');
    expect(content).not.toContain('closed all day');
  });

  it('gives dated PICKUP hours as that date’s, and their special day as special', async () => {
    const pickupDay = (
      date: { year: number; month: number; day: number },
      open: number,
      close: number,
    ) => ({
      open: { day: 2, hour: open, minute: 0, date },
      close: { day: 2, hour: close, minute: 0, date },
    });
    const { lookup } = setup(
      placeDetailsOf({
        ...PHARMACY,
        currentSecondaryOpeningHours: [
          {
            secondaryHoursType: 'PICKUP',
            periods: [pickupDay(day(2026, 12, 8), 11, 13)],
            specialDays: [{ date: day(2026, 12, 8) }],
          },
        ],
      }),
    );
    const { content } = await lookup
      .bind(context())
      .run({ placeId: 'ChIJfarmaciasol', date: '2026-12-08' }, { signal });
    expect(content).toContain(
      "Google's typed PICKUP hours at this place, a separate schedule from the shop's own: 11:00–13:00 on 2026-12-08",
    );
    expect(content).toContain('2026-12-08 has special PICKUP hours');
    expect(content).not.toContain('usual Tuesday PICKUP hours');
  });

  it('says a bar open only past midnight is open until then, not closed', async () => {
    const late = {
      periods: [{ open: { day: 5, hour: 22, minute: 0 }, close: { day: 6, hour: 2, minute: 0 } }],
    };
    const { lookup } = setup(
      placeDetailsOf({
        ...PHARMACY,
        regularOpeningHours: late,
        currentOpeningHours: undefined,
        regularSecondaryOpeningHours: [],
      }),
    );
    const { content } = await lookup
      .bind(context())
      .run({ placeId: 'ChIJfarmaciasol', date: '2026-12-19' }, { signal });
    expect(content).toContain(
      'Usual Saturday hours, local to the place: until 02:00 (open since the night before).',
    );
    expect(content).not.toContain('closed all day');
  });

  it('lists typed hours even when Google has none for the place itself', async () => {
    const { lookup } = setup(
      placeDetailsOf({
        ...PHARMACY,
        regularOpeningHours: undefined,
        currentOpeningHours: undefined,
      }),
    );
    const { content } = await lookup
      .bind(context())
      .run({ placeId: 'ChIJfarmaciasol', date: '2026-12-07' }, { signal });
    expect(content).toContain('Google has no opening hours for this place.');
    expect(content).toContain('usual Monday PICKUP hours at this place');
    expect(content).toContain(': 10:00–19:00.');
  });

  it('never gives a several-day opening’s closing time as the next day’s', async () => {
    const long = {
      periods: [{ open: { day: 1, hour: 9, minute: 0 }, close: { day: 3, hour: 18, minute: 0 } }],
    };
    const { lookup } = setup(
      placeDetailsOf({
        ...PHARMACY,
        regularOpeningHours: long,
        currentOpeningHours: undefined,
        regularSecondaryOpeningHours: [],
      }),
    );
    const { content } = await lookup
      .bind(context())
      .run({ placeId: 'ChIJfarmaciasol', date: '2026-12-14' }, { signal });
    expect(content).toContain(
      'Usual Monday hours, local to the place: from 09:00, staying open past midnight (it closes on a later day).',
    );
    expect(content).not.toContain('18:00 (next day)');
  });

  it('counts a lookup with hours as Enterprise, and one without as Pro', async () => {
    const { usage, lookup } = setup();
    await lookup.bind(context()).run({ placeId: 'ChIJfarmaciasol' }, { signal });
    await lookup.bind(context()).run({ placeId: 'ChIJfarmaciasol', hours: false }, { signal });
    expect(usage.reserve.mock.calls.map((call) => [call[2], call[3]])).toEqual([
      ['place_details_enterprise', 1000],
      ['place_details_pro', 5000],
    ]);
  });

  it('refuses hours once the month’s free lookups with hours are used, and says what still works', async () => {
    const { places, usage, lookup } = setup();
    usage.reserve.mockResolvedValueOnce(false);
    const { content, data } = await lookup
      .bind(context())
      .run({ placeId: 'ChIJfarmaciasol' }, { signal });
    expect(content).toContain('lookups with hours for 2026-12 are used up (1000 a month');
    expect(content).toContain('hours set to false still gives the address');
    expect(places.details).not.toHaveBeenCalled();
    expect(stepOutcomeOfData(data?.[STEP_OUTCOME_DATA_KEY])?.reason).toBe(
      'The free lookups with hours for 2026-12 are used up until 2027-01-01',
    );
  });

  it('names the lookups, not those with hours, when a lookup without hours is refused', async () => {
    const { usage, lookup } = setup();
    usage.reserve.mockResolvedValueOnce(false);
    const { data } = await lookup
      .bind(context())
      .run({ placeId: 'ChIJfarmaciasol', hours: false }, { signal });
    expect(stepOutcomeOfData(data?.[STEP_OUTCOME_DATA_KEY])?.reason).toBe(
      'The free lookups for 2026-12 are used up until 2027-01-01',
    );
  });

  it('asks Google for no hours when the turn needs none', async () => {
    const { places, lookup } = setup();
    const { content } = await lookup
      .bind(context())
      .run({ placeId: 'ChIJfarmaciasol', hours: false }, { signal });
    expect(places.details).toHaveBeenCalledWith(KEY, 'ChIJfarmaciasol', { hours: false }, signal);
    expect(content).toContain('Hours were not asked for.');
    expect(content).not.toContain('Opening hours on');
  });

  it('says a closed business is closed before any hours', async () => {
    const { lookup } = setup(placeDetailsOf({ ...PHARMACY, businessStatus: 'CLOSED_PERMANENTLY' }));
    const { content } = await lookup
      .bind(context())
      .run({ placeId: 'ChIJfarmaciasol' }, { signal });
    expect(content).toContain('permanently closed');
  });

  it('says an unknown place ID is unknown', async () => {
    const { lookup } = setup(null);
    const { content, data } = await lookup
      .bind(context())
      .run({ placeId: 'ChIJnothing' }, { signal });
    expect(content).toContain('knows no place with the ID ChIJnothing');
    expect(stepOutcomeOfData(data?.[STEP_OUTCOME_DATA_KEY])?.reason).toBe(
      'Google knows no such place',
    );
  });

  it('refuses a date that is not one', async () => {
    const { places, lookup } = setup();
    const result = await lookup
      .bind(context())
      .run({ placeId: 'ChIJfarmaciasol', date: '2026-02-30' }, { signal });
    expect(result.isError).toBe(true);
    expect(places.details).not.toHaveBeenCalled();
  });

  it(`stops a turn at ${PLACE_LOOKUPS_PER_TURN} lookups`, async () => {
    const { places, lookup } = setup();
    const turn = lookup.bind(context());
    for (let call = 0; call < PLACE_LOOKUPS_PER_TURN; call++) {
      await turn.run({ placeId: 'ChIJfarmaciasol' }, { signal });
    }
    const over = await turn.run({ placeId: 'ChIJfarmaciasol' }, { signal });
    expect(over.content).toContain('the limit');
    expect(stepOutcomeOfData(over.data?.[STEP_OUTCOME_DATA_KEY])?.reason).toContain(
      'places one turn may look up',
    );
    expect(places.details).toHaveBeenCalledTimes(PLACE_LOOKUPS_PER_TURN);
  });

  it('says a Google failure in words', async () => {
    const { places, lookup } = setup();
    places.details.mockRejectedValueOnce(new PlacesUnavailableError('Google Places answered 500'));
    const { content, data, isError } = await lookup
      .bind(context())
      .run({ placeId: 'ChIJfarmaciasol' }, { signal });
    expect(isError).toBe(false);
    expect(content).toContain('Failed: Google Places answered 500.');
    expect(stepOutcomeOfData(data?.[STEP_OUTCOME_DATA_KEY])?.reason).toBe(
      'Google Places answered 500',
    );
  });
});
