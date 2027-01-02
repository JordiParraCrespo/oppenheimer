import { emptyScope } from '@oppenheimer/backend-authz';
import { FakeClock, Time } from '@oppenheimer/backend-core';
import { testId } from '../../../../../__tests__/ids.spec-support';
import { codedReason } from '../../../../__tests__/coded-reason.spec-support';
import type { BotToolContext } from '../../../../application/tools/bot-tool.factory';
import { NO_PERMISSIONS } from '../../../../domain/approvals/bot-tool-permission.policy';
import {
  STEP_OUTCOME_DATA_KEY,
  stepOutcomeOfData,
} from '../../../../domain/messages/bot-step-outcome.policy';
import { BotTurnBudget } from '../../../../domain/turns/bot-turn-budget.policy';
import { aemetFile } from '../../__tests__/aemet-feeds.spec-support';
import {
  GEOCODING_ANSWERS,
  MET_NORWAY_LISBON,
} from '../../__tests__/world-weather-feeds.spec-support';
import { AemetWeatherGateway } from '../../infrastructure/aemet-weather.gateway';
import { WorldWeatherGateway } from '../../infrastructure/world-weather.gateway';
import { BotWeatherToolsFactory, WEATHER_CALLS_PER_TURN } from '../bot-weather-tools.factory';

/**
 * `weather_forecast` as the model reads it, over AEMET's real files of
 * 2026-11-29 served by a `fetch` double: the factory, the gateway, the
 * mapper and the window policy together. What breaks these: a race window
 * answered in UTC or as a day's summary, a six-hour probability split into
 * hours, a guessed municipality, an old forecast or unread warnings said as
 * a forecast or as "no warnings", and AEMET's 429 read as anything but a
 * wait. The interval conventions themselves are `aemet-forecast.mapper.spec.ts`.
 */

const NOW = Time.fromDate(new Date('2026-11-29T09:00:00Z'));
const clock = new FakeClock(NOW);

const context = (): BotToolContext => ({
  owner: emptyScope(testId('owner-1'), testId('org-1')),
  organizationId: testId('org-1'),
  botId: testId('bot-1'),
  conversationId: 'bot-1',
  turnId: 'turn-1',
  homeHostId: null,
  timeZone: 'UTC',
  permission: 'auto',
  permissions: NO_PERMISSIONS,
  budget: new BotTurnBudget(),
  clock: clock,
  credentialScopes: null,
  approvals: { request: vi.fn() },
});

/**
 * AEMET, Open-Meteo's geocoding and MET Norway as they answered that day;
 * `overrides` replaces an answer by AEMET's file name, the name looked up,
 * or `met`.
 */
function serveAemet(overrides: Record<string, () => Response> = {}) {
  const fetchDouble = vi.fn(async (input: string | URL | Request) => {
    const url = new URL(String(input));
    if (url.hostname === 'geocoding-api.open-meteo.com') {
      const name = url.searchParams.get('name') ?? '';
      const override = overrides[name];
      if (override) return override();
      const key = `${url.searchParams.get('language')}:${name}`;
      return new Response(GEOCODING_ANSWERS[key] ?? '{"generationtime_ms":0.1}');
    }
    if (url.hostname === 'api.met.no') return overrides.met?.() ?? new Response(MET_NORWAY_LISBON);
    const name = url.pathname.slice(url.pathname.lastIndexOf('/') + 1);
    const override = overrides[name];
    if (override) return override();
    const bytes = aemetFile(name);
    return bytes
      ? new Response(bytes, { status: 200 })
      : new Response('not found', { status: 404 });
  });
  vi.stubGlobal('fetch', fetchDouble);
  return fetchDouble;
}

function tool() {
  const world = new WorldWeatherGateway();
  const [definition] = new BotWeatherToolsFactory(
    new AemetWeatherGateway(),
    world,
    world,
    clock,
  ).definitions();
  if (!definition) throw new Error('weather_forecast is not defined');
  return definition.bind(context());
}

const signal = new AbortController().signal;

async function ask(location: string, start: string, end: string): Promise<string> {
  const { content } = await tool().run({ location, start, end }, { signal });
  return content;
}

beforeEach(() => {
  clock.set(NOW);
});

describe('weather_forecast', () => {
  it('answers a 10:00 Barcelona race with its hours on Barcelona’s clock, each value with its interval', async () => {
    serveAemet();
    const content = await ask('Barcelona', '2026-11-30T10:00', '2026-11-30T12:00');

    expect(content).toContain(
      "AEMET (Spain's official weather service) forecast for Barcelona (Barcelona, Spain, INE 08019)",
    );
    expect(content).toContain('Europe/Madrid');
    expect(content).toContain('Window asked: 2026-11-30 10:00 → 12:00 (UTC+01:00)');
    expect(content).toContain('Issued at 2026-11-29 08:05 (UTC+01:00)');
    expect(content).toContain(
      '- 2026-11-30 10:00 → 11:00 (UTC+01:00): temperature at 10:00 12 °C; precipitation 0 mm; strongest gust 20 km/h',
    );
    expect(content).toContain(
      '- 2026-11-30 11:00 → 12:00 (UTC+01:00): temperature at 11:00 13 °C; precipitation 0 mm; strongest gust 20 km/h',
    );
    expect(content).toContain('- Temperature at 2026-11-30 12:00 (UTC+01:00): 15 °C');
    expect(content).not.toContain('09:00 → 10:00');
  });

  it('keeps the six-hour rain probability whole beside the hourly values', async () => {
    serveAemet();
    const content = await ask('Barcelona', '2026-11-30T10:00', '2026-11-30T12:00');
    expect(content).toContain('- 2026-11-30 07:00 → 13:00 (UTC+01:00): 0 %');
    expect(content).not.toMatch(/10:00 → 11:00 \(UTC\+01:00\): 0 %/);
  });

  it('says a window past the forecast’s last hour is outside its coverage, with no values', async () => {
    serveAemet();
    const content = await ask('Barcelona', '2026-11-30T23:00', '2026-12-01T03:00');
    expect(content).toContain(
      '- 2026-11-30 23:00 (UTC+01:00) → 2026-12-01 00:00 (UTC+01:00): temperature at 23:00',
    );
    expect(content).toContain(
      "Outside the forecast's coverage, so no values: 2026-12-01 01:00 → 03:00 (UTC+01:00).",
    );
    const later = await ask('Barcelona', '2026-12-02T10:00', '2026-12-02T12:00');
    expect(later).toContain('No forecast for this window');
    expect(later).not.toContain('temperature at');
  });

  it('refuses to forecast from a file issued more than twelve hours ago', async () => {
    clock.set(Time.fromDate(new Date('2026-11-29T20:00:00Z')));
    serveAemet();
    const content = await ask('Barcelona', '2026-11-30T10:00', '2026-11-30T12:00');
    expect(content).toContain('No forecast: the latest forecast was issued at 2026-11-29 08:05');
    expect(content).not.toContain('temperature at');
  });

  it('asks which place rather than forecasting a name two municipalities share', async () => {
    const fetchDouble = serveAemet();
    const content = await ask('Sada', '2026-11-30T10:00', '2026-11-30T12:00');
    expect(content).toContain(
      '"Sada" is more than one place: Sada (A Coruña, Spain, INE 15075); Sada (Navarra, Spain, INE 31212)',
    );
    expect(content).toContain('Nothing was forecast');
    expect(fetchDouble).not.toHaveBeenCalled();
  });

  it('lists the province’s warnings apart from the forecast, each with its zone, level and exact validity', async () => {
    serveAemet();
    const content = await ask('Madrid', '2026-11-29T09:00', '2026-11-29T11:00');
    const [forecast, warnings] = content.split('Official warnings (AEMET Meteoalerta)');
    expect(forecast).toContain('temperature at 10:00');
    expect(forecast).not.toContain('fog');
    expect(warnings).toContain('province of Madrid');
    expect(warnings).toContain('zone Sur, Vegas y Oeste [722803]');
    expect(content).not.toContain('No warnings');
    expect(content).toContain(
      '- Yellow (amarillo) (Moderate), Moderate fog warning, zone Metropolitana y Henares [722802]: from 2026-11-29 00:00 (UTC+01:00) to 2026-11-29 09:59 (UTC+01:00).',
    );
  });

  it('says no warnings only when the feed was read and reaches past the window', async () => {
    serveAemet();
    const content = await ask('Barcelona', '2026-11-30T10:00', '2026-11-30T12:00');
    expect(content).toContain('No warnings in force for the province during the window');

    const beyond = await ask('Barcelona', '2026-12-01T22:00', '2026-12-02T02:00');
    expect(beyond).not.toContain('No warnings in force');
    expect(beyond).toContain('later ones may not be issued yet');
  });

  it('never reads warnings it could not fetch as “no warnings”', async () => {
    serveAemet({ 'CAP_AFAC69_RSS.xml': () => new Response('down', { status: 503 }) });
    const content = await ask('Barcelona', '2026-11-30T10:00', '2026-11-30T12:00');
    expect(content).toContain('Warnings unavailable: AEMET answered 503');
    expect(content).toContain('This does not mean there are none');
    expect(content).not.toContain('No warnings');
    expect(content).toContain('temperature at 10:00 12 °C');
  });

  it('lists a warning whose document could not be read rather than dropping it', async () => {
    serveAemet({
      'Z_CAP_C_LEMM_20261128172556_AFAZ722802NINI2909.xml': () =>
        new Response('down', { status: 500 }),
    });
    const content = await ask('Madrid', '2026-11-29T09:00', '2026-11-29T11:00');
    expect(content).toContain(
      'could not be read, so their times are unknown: Aviso. Nivel amarillo. Nieblas. Metropolitana y Henares',
    );
    expect(content).toContain('zone Sur, Vegas y Oeste [722803]');
    expect(content).not.toContain('No warnings');
  });

  it('lists warnings whose files came back as something other than a CAP, never “no warnings”', async () => {
    const maintenance = () => new Response('<html><body>Servicio no disponible</body></html>');
    serveAemet({
      'Z_CAP_C_LEMM_20261128172556_AFAZ722802NINI2909.xml': maintenance,
      'Z_CAP_C_LEMM_20261128095854_AFAZ722803NINI2909.xml': maintenance,
    });
    const content = await ask('Madrid', '2026-11-29T09:00', '2026-11-29T11:00');
    expect(content).toContain('could not be read, so their times are unknown');
    expect(content).not.toContain('No warnings');
  });

  it('answers a race in Lisbon from MET Norway on Lisbon’s clock, each value with its interval', async () => {
    const fetchDouble = serveAemet();
    const content = await ask('Lisbon', '2026-11-30T10:00', '2026-11-30T12:00');
    expect(content).toContain('MET Norway (a model forecast, not an official national service');
    expect(content).toContain('Lisbon (Lisbon District, Portugal)');
    expect(content).toContain('Europe/Lisbon');
    expect(content).toContain('Window asked: 2026-11-30 10:00 → 12:00 (UTC+00:00)');
    expect(content).toContain('Issued at 2026-11-29 11:20 (UTC+00:00)');
    expect(content).toContain(
      '- 2026-11-30 10:00 → 11:00 (UTC+00:00): temperature at 10:00 11.8 °C; precipitation 0 mm; strongest gust unavailable',
    );
    expect(content).toContain('Chance of precipitation: the forecast gave none for this window.');
    const metCall = fetchDouble.mock.calls.find(([url]) => String(url).includes('api.met.no'));
    expect(String(metCall?.[0])).toContain('lat=38.7251&lon=-9.1498');
  });

  it('never says “no warnings” where no official warnings source is connected', async () => {
    serveAemet();
    const content = await ask('Lisbon', '2026-11-30T10:00', '2026-11-30T12:00');
    expect(content).toContain(
      'Warnings unavailable: no official warnings source is connected for Portugal yet. This does not mean there are none.',
    );
    expect(content).not.toContain('No warnings');
  });

  it('asks which place rather than forecasting a name several towns abroad share', async () => {
    const fetchDouble = serveAemet();
    const content = await ask('Springfield', '2026-11-30T10:00', '2026-11-30T12:00');
    expect(content).toContain('"Springfield" is more than one place');
    expect(content).toContain('Springfield (Missouri, United States)');
    expect(fetchDouble.mock.calls.some(([url]) => String(url).includes('api.met.no'))).toBe(false);
  });

  it('says a place that cannot be found is not found, and forecasts nothing', async () => {
    serveAemet();
    const content = await ask('Xyzzyqqq', '2026-11-30T10:00', '2026-11-30T12:00');
    expect(content).toBe(
      'No place called "Xyzzyqqq" was found. Ask the person where they mean, or try the name with its country ("Name, Country").',
    );
  });

  it('says MET Norway being down as no forecast, never as values', async () => {
    serveAemet({ met: () => new Response('down', { status: 503 }) });
    const content = await ask('Lisbon', '2026-11-30T10:00', '2026-11-30T12:00');
    expect(content).toContain('No forecast: MET Norway answered 503.');
    expect(content).not.toContain('temperature at');
  });

  it('asks between Guadalajara in Spain and in Mexico rather than picking Spain’s', async () => {
    const fetchDouble = serveAemet();
    const content = await ask('Guadalajara', '2026-11-30T10:00', '2026-11-30T12:00');
    expect(content).toContain(
      '"Guadalajara" is more than one place: Guadalajara (Guadalajara, Spain, INE 19130); Guadalajara (Jalisco, Mexico)',
    );
    expect(fetchDouble.mock.calls.some(([url]) => /aemet|met\.no/.test(String(url)))).toBe(false);
  });

  it('forecasts Bordeaux when asked for it by its Spanish name', async () => {
    serveAemet();
    const content = await ask('Burdeos', '2026-11-30T10:00', '2026-11-30T12:00');
    expect(content).toContain('Europe/Paris');
    expect(content).not.toContain('Philippines');
  });

  it('answers Seville with AEMET’s forecast and warnings for Sevilla, not a model’s', async () => {
    serveAemet();
    const content = await ask('Seville', '2026-11-30T10:00', '2026-11-30T12:00');
    expect(content).toContain("AEMET (Spain's official weather service) forecast for Sevilla");
    expect(content).toContain('Official warnings (AEMET Meteoalerta) for the province of Sevilla');
    expect(content).not.toContain('no official warnings source');
  });

  it('says a lookup that only half answered could not be made, never the wrong town', async () => {
    const fetchDouble = vi.fn(async (input: string | URL | Request) => {
      const url = new URL(String(input));
      if (url.searchParams.get('language') === 'es') return new Response('down', { status: 503 });
      return new Response(GEOCODING_ANSWERS[`en:${url.searchParams.get('name')}`] ?? '{}');
    });
    vi.stubGlobal('fetch', fetchDouble);
    const { content, data } = await tool().run(
      { location: 'Burdeos', start: '2026-11-30T10:00', end: '2026-11-30T12:00' },
      { signal },
    );
    expect(stepOutcomeOfData(data?.[STEP_OUTCOME_DATA_KEY])?.reason).toMatch(
      /^Open-Meteo answered 503/,
    );
    expect(content).toContain(
      'The place "Burdeos" could not be looked up: Open-Meteo answered 503.',
    );
    expect(content).not.toContain('Philippines');
  });

  it('answers the lookup’s 429 as a wait, not as an unknown place', async () => {
    serveAemet({
      Lisbon: () =>
        new Response('{"error":true,"reason":"Minutely API request limit exceeded"}', {
          status: 429,
        }),
    });
    const result = await tool().run(
      { location: 'Lisbon', start: '2026-11-30T10:00', end: '2026-11-30T12:00' },
      { signal },
    );
    expect(result.isError).toBe(true);
    expect(result.content).toMatch(/^BOTS_053: Open-Meteo is limiting our requests/);
  });

  it('answers AEMET’s 429 as a wait with its time, not as a forecast', async () => {
    // The gateway reads the retry-after on the system's clock.
    vi.useFakeTimers({ toFake: ['Date'], now: NOW.toDate() });
    onTestFinished(() => void vi.useRealTimers());
    serveAemet({
      'localidad_h_08019.xml': () =>
        new Response('busy', { status: 429, headers: { 'retry-after': '60' } }),
    });
    const result = await tool().run(
      { location: 'Barcelona', start: '2026-11-30T10:00', end: '2026-11-30T12:00' },
      { signal },
    );
    expect(result.isError).toBe(true);
    expect(result.content).toMatch(
      /^BOTS_053: AEMET is limiting our requests until 2026-11-29T09:01:00.000Z/,
    );
    expect(result.content).not.toContain('temperature at');
  });

  it('reads a window with an offset as that instant, and refuses one already over', async () => {
    serveAemet();
    const content = await ask('Barcelona', '2026-11-30T09:00Z', '2026-11-30T10:00Z');
    expect(content).toContain('Window asked: 2026-11-30 10:00 → 11:00 (UTC+01:00)');
    const past = await ask('Barcelona', '2026-11-28T10:00', '2026-11-28T12:00');
    expect(past).toContain('Refused: the window ended at 2026-11-28 12:00 (UTC+01:00)');
  });

  // What breaks this: a forecast nobody got drawn in the chat as one that came.
  it.each([
    ['Lisbon', '2026-11-30T10:00', '2026-11-30T12:00', 'MET Norway answered 503.'],
    ['Xyzzyqqq', '2026-11-30T10:00', '2026-11-30T12:00', 'No such place'],
    ['Sada', '2026-11-30T10:00', '2026-11-30T12:00', 'More than one place has that name'],
    ['Barcelona', 'soon', '2026-11-30T12:00', 'Not a time: soon'],
    ['Barcelona', '2026-11-30T12:00', '2026-11-30T10:00', 'The end is not after the start'],
    ['Barcelona', '2026-11-30T10:00', 'later', 'Not a time: later'],
    ['Barcelona', '2026-11-30T10:00', '2026-12-03T11:00', 'Longer than 72 hours'],
    // Exactly 72 hours is a window it takes, here past what the feed covers.
    ['Barcelona', '2026-12-10T10:00', '2026-12-13T10:00', 'The forecast does not reach that time'],
    ['Barcelona', '2026-11-28T10:00', '2026-11-28T12:00', 'That time has passed'],
  ])(
    'says for the chat why %s from %s to %s has no forecast',
    async (location, start, end, why) => {
      serveAemet({ met: () => new Response('down', { status: 503 }) });
      const { data, content } = await tool().run({ location, start, end }, { signal });
      // The bot reads its own words for it; a provider's answer is told to both.
      if (!why.startsWith('MET Norway')) expect(content).not.toContain(why);
      expect(stepOutcomeOfData(data?.[STEP_OUTCOME_DATA_KEY])).toMatchObject({
        kind: 'failed',
        reason: why,
      });
    },
  );

  it(`stops a turn at ${WEATHER_CALLS_PER_TURN} forecasts, and says so in the chat`, async () => {
    const asked = serveAemet();
    const turn = tool();
    const input = { location: 'Barcelona', start: '2026-11-30T10:00', end: '2026-11-30T12:00' };
    const first = await turn.run(input, { signal });
    expect(stepOutcomeOfData(first.data?.[STEP_OUTCOME_DATA_KEY])).toBeNull();
    for (let call = 1; call < WEATHER_CALLS_PER_TURN; call++) await turn.run(input, { signal });
    const before = asked.mock.calls.length;
    const over = await turn.run(input, { signal });
    expect(codedReason(over.data)).toBe(
      `Over the ${WEATHER_CALLS_PER_TURN} forecasts one turn may ask for`,
    );
    expect(over.content).not.toContain('forecasts one turn may ask for');
    expect(asked).toHaveBeenCalledTimes(before);
  });
});
