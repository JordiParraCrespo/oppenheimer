import { RedisCacheService } from '@oppenheimer/backend-cache';
import { redisFake } from '../../../__tests__/store-fakes.spec-support';
import { aemetFile } from '../../__tests__/aemet-feeds.spec-support';
import {
  GEOCODING_ANSWERS,
  MET_NORWAY_LISBON,
} from '../../__tests__/world-weather-feeds.spec-support';
import { pickWorldPlace, resolveWeatherPlace } from '../../domain/places/weather-place.policy';
import { WorldWeatherMapper } from '../../world-weather.mapper';
import { AemetWeatherGateway } from '../aemet-weather.gateway';
import { WorldWeatherGateway } from '../world-weather.gateway';

/**
 * Two turns asking for the same uncached weather share one request to the
 * provider, and each may be stopped on its own. What breaks these: the shared
 * request carrying the signal of whichever turn asked first, so stopping that
 * turn fails the other; or a stopped turn left waiting for an answer it no
 * longer wants.
 */

/** The process's cache over a map: what a load stores is found by the next read. */
function cacheOverMap() {
  const entries = new Map<string, string>();
  const redis = redisFake({
    get: vi.fn(async (key: string) => entries.get(key) ?? null),
    mget: vi.fn(async (...keys: string[]) => keys.map((key) => entries.get(key) ?? null)),
    eval: vi.fn(async (_script: string, keys: number, key: string, ...args: unknown[]) => {
      // Two keys store a load; one is the geocoder's budget, never spent here.
      if (keys === 2) entries.set(key, String(args[1]));
      return 1;
    }),
  });
  return new RedisCacheService(redis);
}

/** What a provider answers with: AEMET's bytes, MET Norway's text. */
type Body = ConstructorParameters<typeof Response>[0];

/** A provider that answers when told to, and gives up on a request whose signal aborts, as `fetch` does. */
function heldProvider() {
  const requests: { url: string; signal: AbortSignal; answer: (body: Body) => void }[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string, { signal }: { signal: AbortSignal }) => {
      signal.throwIfAborted();
      return new Promise<Response>((resolve, reject) => {
        signal.addEventListener('abort', () => reject(signal.reason), { once: true });
        requests.push({ url, signal, answer: (body) => resolve(new Response(body)) });
      });
    }),
  );
  return requests;
}

function aemetPlace() {
  const found = resolveWeatherPlace('Barcelona');
  if (found.kind !== 'place') throw new Error('Barcelona is a municipality');
  return found.place;
}

function worldPlace() {
  const places = WorldWeatherMapper.toPlaces(JSON.parse(GEOCODING_ANSWERS['en:Lisbon'] ?? '{}'));
  const picked = pickWorldPlace('Lisbon', places);
  if (picked.kind !== 'place') throw new Error('Lisbon is a place');
  return picked.place;
}

const PROVIDERS = [
  {
    provider: 'AEMET',
    body: () => aemetFile('localidad_h_08019.xml'),
    reader: () => {
      const gateway = new AemetWeatherGateway(cacheOverMap());
      return (signal: AbortSignal) => gateway.forecast(aemetPlace(), signal);
    },
  },
  {
    provider: 'MET Norway',
    body: () => MET_NORWAY_LISBON,
    reader: () => {
      const gateway = new WorldWeatherGateway(cacheOverMap());
      return (signal: AbortSignal) => gateway.forecast(worldPlace(), signal);
    },
  },
];

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe.each(PROVIDERS)('A $provider forecast two turns ask for at once', ({ body, reader }) => {
  it('reaches the second when the first is stopped, which does not wait for it', async () => {
    const requests = heldProvider();
    const read = reader();
    const stopped = new AbortController();
    const first = read(stopped.signal);
    const second = read(new AbortController().signal);
    await vi.waitFor(() => expect(requests).toHaveLength(1));

    stopped.abort(new Error('the turn was stopped'));

    // Settled while the provider still has not answered.
    await expect(first).resolves.toMatchObject({ kind: 'failed' });
    expect(requests[0]?.signal.aborted).toBe(false);

    requests[0]?.answer(body());
    await expect(second).resolves.toMatchObject({ kind: 'forecast' });
    expect(requests).toHaveLength(1);
  });

  it('reaches the first when the second, which joined it, is stopped', async () => {
    const requests = heldProvider();
    const read = reader();
    const stopped = new AbortController();
    const first = read(new AbortController().signal);
    const second = read(stopped.signal);
    await vi.waitFor(() => expect(requests).toHaveLength(1));

    stopped.abort(new Error('the turn was stopped'));

    await expect(second).resolves.toMatchObject({ kind: 'failed' });
    requests[0]?.answer(body());
    await expect(first).resolves.toMatchObject({ kind: 'forecast' });
  });

  it('is kept for the next turn when everyone who asked is stopped', async () => {
    const requests = heldProvider();
    const read = reader();
    const stopped = new AbortController();
    const asked = [read(stopped.signal), read(stopped.signal)];
    await vi.waitFor(() => expect(requests).toHaveLength(1));

    stopped.abort(new Error('the turn was stopped'));
    await Promise.all(asked);
    requests[0]?.answer(body());

    await expect(read(new AbortController().signal)).resolves.toMatchObject({ kind: 'forecast' });
    expect(requests).toHaveLength(1);
  });

  it.each([200, 503])(
    'is asked for again once a %i whose body stalls is out of time',
    async (status) => {
      // `fetch` can stop heeding its signal once the headers are in, so nothing
      // here ends the body but the reader's own deadline.
      const time = new AbortController();
      vi.spyOn(AbortSignal, 'timeout').mockReturnValueOnce(time.signal);
      const dropped = vi.fn();
      const stalled = new ReadableStream({
        start: (stream) => stream.enqueue(new Uint8Array([60])),
        cancel: dropped,
      });
      const fetched = vi.fn().mockResolvedValueOnce(new Response(stalled, { status }));
      vi.stubGlobal('fetch', fetched);
      const read = reader();
      const first = read(new AbortController().signal);
      await vi.waitFor(() => expect(stalled.locked).toBe(true));

      time.abort(new DOMException('Out of time', 'TimeoutError'));

      await expect(first).resolves.toMatchObject({ kind: 'failed' });
      expect(dropped).toHaveBeenCalledTimes(1);
      fetched.mockResolvedValueOnce(new Response(body()));
      await expect(read(new AbortController().signal)).resolves.toMatchObject({ kind: 'forecast' });
    },
  );

  it('is not asked for by a turn already stopped', async () => {
    const requests = heldProvider();

    await expect(reader()(AbortSignal.abort())).resolves.toMatchObject({ kind: 'failed' });

    expect(requests).toHaveLength(0);
  });
});

it('finds a place for the second turn when the first to look it up is stopped', async () => {
  const requests = heldProvider();
  const gateway = new WorldWeatherGateway(cacheOverMap());
  const stopped = new AbortController();
  const first = gateway.locate('Lisbon', stopped.signal);
  const second = gateway.locate('Lisbon', new AbortController().signal);
  // One request per language, shared by both turns.
  await vi.waitFor(() => expect(requests).toHaveLength(2));

  stopped.abort(new Error('the turn was stopped'));
  await expect(first).resolves.toMatchObject({ kind: 'failed' });

  for (const { url, answer } of requests) {
    const language = new URL(url).searchParams.get('language');
    answer(GEOCODING_ANSWERS[`${language}:Lisbon`] ?? '{}');
  }
  await expect(second).resolves.toMatchObject({
    kind: 'found',
    places: expect.arrayContaining([expect.objectContaining({ country: 'Portugal' })]),
  });
});
