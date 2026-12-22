import type { CacheKey, CacheService } from '@oppenheimer/backend-cache';
import type { UpstreamLimiter } from '@oppenheimer/backend-core';
import { promptText } from '../domain/bot-prompt-text.policy';
import { untilAborted } from './until-aborted.util';

const TIMEOUT_MS = 10_000;
/** The largest weather file read: an AEMET hourly forecast is ~25 kB, a MET Norway one ~60 kB. */
const BODY_MAX_BYTES = 1_000_000;

/** A weather provider that answered, but not with what was asked: a status, or a body too large. */
export class WeatherFetchError extends Error {}

/**
 * One GET to a weather provider through its limiter, bounded in time and in
 * size while it is read. A rate limit is the limiter's throw; any other
 * answer but a 2xx is a {@link WeatherFetchError} naming the provider and
 * the status, in words for the model. A request several callers share is given
 * no `signal`, and is bounded by its time alone.
 */
export async function fetchWeatherBytes(
  limiter: UpstreamLimiter,
  bucket: string,
  provider: string,
  url: string,
  headers: Record<string, string>,
  signal: AbortSignal | undefined,
): Promise<Uint8Array> {
  const { response } = await limiter.exchange(bucket, async () => {
    const deadline = AbortSignal.any([
      AbortSignal.timeout(TIMEOUT_MS),
      ...(signal ? [signal] : []),
    ]);
    const answer = await fetch(url, { headers, redirect: 'error', signal: deadline });
    // Holds the whole `answer`, not its body alone: Node cancels the unread
    // body of a `Response` it collects, and that reads as an empty one.
    const read = () => readBody(answer, deadline);
    return {
      ok: answer.ok,
      status: answer.status,
      headers: answer.headers,
      read,
      // What the limiter reads of a refusal, inside its slot.
      text: async () => new TextDecoder().decode(await read()),
    };
  });
  if (!response.ok) throw new WeatherFetchError(`${provider} answered ${response.status}.`);
  return response.read();
}

/**
 * The whole body, up to its cap and until `deadline`. The deadline is enforced
 * here as well as in `fetch`: once the headers are in, Node may collect what
 * ties a request to its signal, and a body that stalls would then hang.
 */
async function readBody({ body }: Response, deadline: AbortSignal): Promise<Uint8Array> {
  if (!body) return new Uint8Array();
  const reader = body.getReader();
  const drop = () => void reader.cancel(deadline.reason).catch(() => undefined);
  deadline.addEventListener('abort', drop, { once: true });
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      deadline.throwIfAborted();
      const { done, value } = await reader.read();
      // Dropping the reader ends its read as `done`, on a body cut short.
      deadline.throwIfAborted();
      if (done) return Buffer.concat(chunks);
      size += value.byteLength;
      if (size > BODY_MAX_BYTES) {
        throw new WeatherFetchError(promptText('weather/tools.feed-too-large'));
      }
      chunks.push(value);
    }
  } finally {
    deadline.removeEventListener('abort', drop);
    drop();
  }
}

/**
 * A provider's answer from the cache, or from `load`. A load in the cache is
 * shared by every caller waiting for the key, so it is not given any one
 * caller's signal: a caller that aborts stops waiting, and the load goes on
 * for the others and for the cache. With no cache it is that caller's alone.
 */
export function readWeatherThrough<T>(
  cache: CacheService | undefined,
  key: CacheKey<T>,
  ttlSeconds: number,
  load: (signal?: AbortSignal) => Promise<T>,
  signal: AbortSignal,
): Promise<T> {
  if (!cache) return load(signal);
  return untilAborted(() => cache.getOrSet<T>(key, ttlSeconds, () => load()), signal);
}
