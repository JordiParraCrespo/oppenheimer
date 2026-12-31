import { ConfigService } from '@nestjs/config';
import { GooglePlacesGateway } from '../google-places.gateway';
import { PlacesUnavailableError } from '../places.port';

/**
 * Google Places (New) against a `fetch` double: the workspace's key and the field mask
 * every call carries (a search asks no hours, a place asks hours only when
 * told to, since Google bills by the richest field), a shared point as a
 * location bias and nothing else, Google's answers read into the port's
 * shapes, a refusal for quota (`429`, or a `403` saying `RESOURCE_EXHAUSTED`)
 * as `BOTS_052` that pauses the next call before the network, and every
 * other failure as `PlacesUnavailableError`.
 */

const signal = new AbortController().signal;

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status });
}

function gateway(): GooglePlacesGateway {
  return new GooglePlacesGateway(
    new ConfigService({ 'bots.googlePlacesUrl': 'https://places.test/' }),
  );
}

/** A workspace's key, as Settings → Model providers hands it to a call. */
const ACCESS = { apiKey: 'workspace-a-key' };

function stubFetch(...answers: Response[]) {
  const fetch = vi.fn<typeof globalThis.fetch>();
  for (const answer of answers) fetch.mockResolvedValueOnce(answer);
  vi.stubGlobal('fetch', fetch);
  return fetch;
}

function headersOf(fetch: ReturnType<typeof stubFetch>, call = 0): Record<string, string> {
  return fetch.mock.calls[call]?.[1]?.headers as Record<string, string>;
}

const EXHAUSTED = {
  error: { code: 429, message: 'Quota exceeded for quota metric', status: 'RESOURCE_EXHAUSTED' },
};

afterEach(() => vi.unstubAllGlobals());

describe('GooglePlacesGateway', () => {
  it('searches by text on the key, asking names and addresses but no hours', async () => {
    const fetch = stubFetch(
      json(200, {
        places: [
          {
            id: 'ChIJverdi12',
            displayName: { text: 'Mail Boxes Etc.' },
            formattedAddress: 'Carrer de Verdi, 12, 08012 Barcelona',
            googleMapsUri: 'https://maps.google.com/?cid=1002',
          },
        ],
      }),
    );
    const found = await gateway().search(
      ACCESS,
      { textQuery: 'Mail Boxes Etc. in Gràcia', near: null },
      signal,
    );
    expect(found).toEqual([
      {
        placeId: 'ChIJverdi12',
        name: 'Mail Boxes Etc.',
        address: 'Carrer de Verdi, 12, 08012 Barcelona',
        mapsUri: 'https://maps.google.com/?cid=1002',
        primaryType: null,
      },
    ]);
    const [url, init] = fetch.mock.calls[0] ?? [];
    expect(url).toBe('https://places.test/v1/places:searchText');
    expect(init?.method).toBe('POST');
    expect(headersOf(fetch)['x-goog-api-key']).toBe('workspace-a-key');
    expect(headersOf(fetch)['x-goog-fieldmask']).not.toMatch(/OpeningHours/);
    expect(JSON.parse(String(init?.body))).toEqual({
      textQuery: 'Mail Boxes Etc. in Gràcia',
      pageSize: 5,
    });
  });

  it('biases a search to a shared point as a circle', async () => {
    const fetch = stubFetch(json(200, {}));
    await gateway().search(
      ACCESS,
      { textQuery: 'Correos', near: { latitude: 41.4, longitude: 2.15, radiusMeters: 1500 } },
      signal,
    );
    expect(JSON.parse(String(fetch.mock.calls[0]?.[1]?.body)).locationBias).toEqual({
      circle: { center: { latitude: 41.4, longitude: 2.15 }, radius: 1500 },
    });
  });

  it('asks hours of a place only when told to', async () => {
    const fetch = stubFetch(json(200, { id: 'ChIJa' }), json(200, { id: 'ChIJa' }));
    await gateway().details(ACCESS, 'ChIJa', { hours: false }, signal);
    await gateway().details(ACCESS, 'ChIJa', { hours: true }, signal);
    expect(headersOf(fetch, 0)['x-goog-fieldmask']).not.toMatch(/OpeningHours/);
    expect(headersOf(fetch, 1)['x-goog-fieldmask']).toContain('currentOpeningHours');
    expect(headersOf(fetch, 1)['x-goog-fieldmask']).toContain('currentSecondaryOpeningHours');
    expect(fetch.mock.calls[1]?.[0]).toBe('https://places.test/v1/places/ChIJa');
  });

  it('reads dated hours, special days and typed hours from a place', async () => {
    stubFetch(
      json(200, {
        id: 'ChIJa',
        displayName: { text: 'Farmàcia Sol' },
        utcOffsetMinutes: 60,
        currentOpeningHours: {
          periods: [
            {
              open: { day: 2, hour: 10, minute: 0, date: { year: 2026, month: 12, day: 8 } },
              close: { day: 2, hour: 14, minute: 0, date: { year: 2026, month: 12, day: 8 } },
            },
            { open: { hour: 9 } },
          ],
          specialDays: [{ date: { year: 2026, month: 12, day: 8 } }],
        },
        regularSecondaryOpeningHours: [
          {
            secondaryHoursType: 'PICKUP',
            periods: [{ open: { day: 1, hour: 10 }, close: { day: 1, hour: 19 } }],
          },
        ],
      }),
    );
    const place = await gateway().details(ACCESS, 'ChIJa', { hours: true }, signal);
    expect(place?.utcOffsetMinutes).toBe(60);
    // The period with no weekday is dropped, not given one.
    expect(place?.current?.periods).toEqual([
      {
        open: { day: 2, hour: 10, minute: 0, date: '2026-12-08' },
        close: { day: 2, hour: 14, minute: 0, date: '2026-12-08' },
      },
    ]);
    expect(place?.current?.specialDays).toEqual(['2026-12-08']);
    expect(place?.typed).toEqual([
      {
        type: 'PICKUP',
        regular: {
          periods: [
            {
              open: { day: 1, hour: 10, minute: 0, date: null },
              close: { day: 1, hour: 19, minute: 0, date: null },
            },
          ],
          weekdayDescriptions: [],
          specialDays: [],
        },
        current: null,
      },
    ]);
  });

  it('answers null for a place Google does not know', async () => {
    stubFetch(json(404, { error: { status: 'NOT_FOUND', message: 'Not found' } }));
    await expect(
      gateway().details(ACCESS, 'ChIJgone', { hours: true }, signal),
    ).resolves.toBeNull();
  });

  it('turns a quota refusal into BOTS_052, and the next call waits without the network', async () => {
    const fetch = stubFetch(json(429, EXHAUSTED), json(200, {}));
    const places = gateway();
    await expect(
      places.search(ACCESS, { textQuery: 'Correos', near: null }, signal),
    ).rejects.toMatchObject({
      code: 'BOTS_052',
    });
    await expect(places.details(ACCESS, 'ChIJa', { hours: true }, signal)).rejects.toMatchObject({
      code: 'BOTS_052',
    });
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('reads a 403 that says RESOURCE_EXHAUSTED as the quota, not as a bad key', async () => {
    stubFetch(json(403, { error: { ...EXHAUSTED.error, code: 403 } }));
    await expect(
      gateway().search(ACCESS, { textQuery: 'Correos', near: null }, signal),
    ).rejects.toMatchObject({ code: 'BOTS_052' });
  });

  it('says any other refusal in Google’s words', async () => {
    stubFetch(json(403, { error: { status: 'PERMISSION_DENIED', message: 'API key not valid.' } }));
    const failure = gateway().search(ACCESS, { textQuery: 'Correos', near: null }, signal);
    await expect(failure).rejects.toBeInstanceOf(PlacesUnavailableError);
    await expect(failure).rejects.toThrow('Google Places answered 403: API key not valid.');
  });

  // What breaks this: a key Google does not know told to the person as a place it does not know.
  it('tells a key Google refuses with a 400 from a malformed id', async () => {
    stubFetch(
      json(400, {
        error: {
          status: 'INVALID_ARGUMENT',
          message: 'API key not valid. Please pass a valid API key.',
        },
      }),
      json(400, { error: { status: 'INVALID_ARGUMENT', message: 'Not a valid Place ID: x' } }),
    );
    const places = gateway();
    await expect(places.details(ACCESS, 'ChIJa', { hours: false }, signal)).rejects.toThrow(
      'Google Places answered 400: API key not valid.',
    );
    await expect(places.details(ACCESS, 'x', { hours: false }, signal)).resolves.toBeNull();
  });

  it('fails a search Google answers with a 400, rather than finding nothing', async () => {
    stubFetch(json(400, { error: { status: 'INVALID_ARGUMENT', message: 'Invalid location.' } }));
    await expect(
      gateway().search(ACCESS, { textQuery: 'Correos', near: null }, signal),
    ).rejects.toThrow('Google Places answered 400: Invalid location.');
  });

  it('pauses only the refused key: another workspace’s key still reaches Google', async () => {
    const fetch = stubFetch(json(429, EXHAUSTED), json(200, { places: [] }));
    const places = gateway();
    await expect(
      places.search(ACCESS, { textQuery: 'Correos', near: null }, signal),
    ).rejects.toMatchObject({
      code: 'BOTS_052',
    });
    await expect(
      places.search({ apiKey: 'workspace-b-key' }, { textQuery: 'Correos', near: null }, signal),
    ).resolves.toEqual([]);
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(headersOf(fetch, 1)['x-goog-api-key']).toBe('workspace-b-key');
  });
});
