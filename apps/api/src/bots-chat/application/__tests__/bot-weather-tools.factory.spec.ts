import { emptyScope } from '@oppenheimer/backend-authz';
import { aemetFile } from '../../__tests__/aemet-feeds.spec-support';
import { NO_PERMISSIONS } from '../../domain/bot-tool-permission.policy';
import { BotTurnBudget } from '../../domain/bot-turn-budget.policy';
import { AemetWeatherGateway } from '../../infrastructure/aemet-weather.gateway';
import type { BotToolContext } from '../bot-tool.factory';
import { BotWeatherToolsFactory } from '../bot-weather-tools.factory';

/**
 * `weather_forecast` as the model reads it, over AEMET's real files of
 * 2026-11-29 served by a `fetch` double: the factory, the gateway, the
 * mapper and the window policy together. What breaks these: a race window
 * answered in UTC or as a day's summary, a six-hour probability split into
 * hours, a guessed municipality, an old forecast or unread warnings said as
 * a forecast or as "no warnings", and AEMET's 429 read as anything but a
 * wait. The interval conventions themselves are `aemet-forecast.mapper.spec.ts`.
 */

const context = (): BotToolContext => ({
  owner: emptyScope('owner-1', 'org-1'),
  organizationId: 'org-1',
  botId: 'bot-1',
  turnId: 'turn-1',
  homeHostId: null,
  timeZone: 'UTC',
  permission: 'auto',
  permissions: NO_PERMISSIONS,
  budget: new BotTurnBudget(),
  approvals: { request: vi.fn() },
});

/** AEMET as it answered that morning; `overrides` replaces an answer by the file's name. */
function serveAemet(overrides: Record<string, () => Response> = {}) {
  const fetchDouble = vi.fn(async (input: string | URL | Request) => {
    const url = String(input);
    const name = url.slice(url.lastIndexOf('/') + 1);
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
  const [definition] = new BotWeatherToolsFactory(new AemetWeatherGateway()).definitions();
  if (!definition) throw new Error('weather_forecast is not defined');
  return definition.bind(context());
}

const signal = new AbortController().signal;

async function ask(location: string, start: string, end: string): Promise<string> {
  const { content } = await tool().run({ location, start, end }, { signal });
  return content;
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-11-29T09:00:00Z'));
});

afterEach(() => {
  vi.useRealTimers();
});

describe('weather_forecast', () => {
  it('answers a 10:00 Barcelona race with its hours on Barcelona’s clock, each value with its interval', async () => {
    serveAemet();
    const content = await ask('Barcelona', '2026-11-30T10:00', '2026-11-30T12:00');

    expect(content).toContain('Barcelona (Barcelona, INE 08019)');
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
    vi.setSystemTime(new Date('2026-11-29T20:00:00Z'));
    serveAemet();
    const content = await ask('Barcelona', '2026-11-30T10:00', '2026-11-30T12:00');
    expect(content).toContain(
      'No forecast: the latest AEMET forecast was issued at 2026-11-29 08:05',
    );
    expect(content).not.toContain('temperature at');
  });

  it('asks which place rather than forecasting a name two municipalities share', async () => {
    const fetchDouble = serveAemet();
    const content = await ask('Sada', '2026-11-30T10:00', '2026-11-30T12:00');
    expect(content).toContain('"Sada" is more than one Spanish municipality');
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

  it('answers AEMET’s 429 as a wait with its time, not as a forecast', async () => {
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
      /^BOTS_051: AEMET is limiting our requests until 2026-11-29T09:01:00.000Z/,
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
});
