import type { UpstreamLimiter } from '@oppenheimer/backend-core';
import { promptText } from '../domain/bot-prompt-text.policy';

const TIMEOUT_MS = 10_000;
/** The largest weather file read: an AEMET hourly forecast is ~25 kB, a MET Norway one ~60 kB. */
const BODY_MAX_BYTES = 1_000_000;

/** A weather provider that answered, but not with what was asked: a status, or a body too large. */
export class WeatherFetchError extends Error {}

/**
 * One GET to a weather provider through its limiter, bounded in time and in
 * size while it is read. A rate limit is the limiter's throw; any other
 * answer but a 2xx is a {@link WeatherFetchError} naming the provider and
 * the status, in words for the model.
 */
export async function fetchWeatherBytes(
  limiter: UpstreamLimiter,
  bucket: string,
  provider: string,
  url: string,
  headers: Record<string, string>,
  signal: AbortSignal,
): Promise<Uint8Array> {
  const { response } = await limiter.exchange(bucket, () =>
    fetch(url, {
      headers,
      redirect: 'error',
      signal: AbortSignal.any([signal, AbortSignal.timeout(TIMEOUT_MS)]),
    }),
  );
  if (!response.ok) throw new WeatherFetchError(`${provider} answered ${response.status}.`);
  if (!response.body) return new Uint8Array();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of response.body) {
    size += chunk.byteLength;
    if (size > BODY_MAX_BYTES) {
      throw new WeatherFetchError(promptText('weather/tools.feed-too-large'));
    }
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}
