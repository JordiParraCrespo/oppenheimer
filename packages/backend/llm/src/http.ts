import { LlmError } from './llm.errors';
import type { LlmProviderId } from './llm.types';
import type { ProviderPause } from './rate-limit';

/**
 * The largest answer read. A completion is at most a few hundred kilobytes, and
 * the server may be any base URL a person typed, so its size is not taken on trust.
 */
const MAX_ANSWER_BYTES = 16 * 1024 * 1024;

/** How much of what a provider said an error repeats. */
const REFUSAL_DETAIL_MAX_CHARS = 300;

/**
 * One JSON POST with a deadline, and every way it can fail turned into an
 * {@link LlmError}.
 *
 * The deadline covers reading the body as well as the headers, which is what
 * makes `timeoutMs` an end-to-end budget rather than a connect timeout. Node's
 * `fetch` keeps only a weak hold on the signal it is given, so each wait is
 * ended here as well when it fires.
 *
 * Over `fetch` rather than a vendor SDK: every provider here is one POST, and a
 * dependency per vendor would buy retries and streaming nothing uses yet.
 */
export async function postJson(
  provider: LlmProviderId,
  url: string,
  headers: Record<string, string>,
  body: unknown,
  options: { timeoutMs?: number; signal?: AbortSignal; pause?: ProviderPause },
): Promise<unknown> {
  options.pause?.assertOpen(provider);

  const signals: AbortSignal[] = [];
  if (options.signal) signals.push(options.signal);
  if (options.timeoutMs && options.timeoutMs > 0) {
    signals.push(AbortSignal.timeout(options.timeoutMs));
  }
  const cut = cutBy(signals);
  try {
    return await exchange(provider, url, headers, body, options, signals, cut.off);
  } finally {
    cut.release();
  }
}

/** Rejects with the reason of the first of `signals` to abort. */
function cutBy(signals: AbortSignal[]): { off: Promise<never>; release(): void } {
  const listening = new AbortController();
  const off = new Promise<never>((_resolve, reject) => {
    for (const signal of signals) {
      const cut = () => reject(signal.reason);
      if (signal.aborted) cut();
      signal.addEventListener('abort', cut, { once: true, signal: listening.signal });
    }
  });
  // It may reject with nobody waiting: between two reads, or beside a `fetch` that threw first.
  off.catch(() => undefined);
  return { off, release: () => listening.abort() };
}

async function exchange(
  provider: LlmProviderId,
  url: string,
  headers: Record<string, string>,
  body: unknown,
  options: { timeoutMs?: number; signal?: AbortSignal; pause?: ProviderPause },
  signals: AbortSignal[],
  cutOff: Promise<never>,
): Promise<unknown> {
  const signal = signals.length > 0 ? AbortSignal.any(signals) : undefined;
  let response: Response;
  try {
    const sent = fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...headers },
      body: JSON.stringify(body),
      signal,
    });
    // An answer that comes after the cut is dropped, which frees its connection.
    cutOff.catch(() => sent.then((late) => late.body?.cancel()).catch(() => undefined));
    response = await Promise.race([sent, cutOff]);
  } catch (error) {
    throw failureFrom(provider, error, options);
  }

  if (!response.ok) {
    // The body is read for the message only; a provider's error shape is not
    // worth modelling, and a body that will not read is not worth failing on.
    let detail = '';
    try {
      detail = (await readText(response, cutOff)) ?? '';
    } catch (error) {
      // A stalled body that the deadline or the caller cut off is a timeout or a
      // cancellation, not an HTTP failure a caller might retry on status.
      if (signals.some(({ aborted }) => aborted)) throw failureFrom(provider, error, options);
    }
    const limited = options.pause?.refusal(
      provider,
      response,
      detail.slice(0, REFUSAL_DETAIL_MAX_CHARS),
    );
    if (limited) throw limited;
    throw new LlmError(
      'http',
      provider,
      `${provider} answered ${response.status}${detail ? `: ${detail.slice(0, REFUSAL_DETAIL_MAX_CHARS)}` : ''}`,
      response.status,
    );
  }

  let text: string | null;
  try {
    text = await readText(response, cutOff);
  } catch (error) {
    throw failureFrom(provider, error, options);
  }
  if (text === null) {
    throw new LlmError(
      'invalid_response',
      provider,
      `${provider} answered more than ${MAX_ANSWER_BYTES} bytes`,
    );
  }
  try {
    return JSON.parse(text);
  } catch (error) {
    throw new LlmError(
      'invalid_response',
      provider,
      `${provider} answered a body that is not JSON`,
      undefined,
      {
        cause: error,
      },
    );
  }
}

/**
 * The body as text, or null past {@link MAX_ANSWER_BYTES}. Leaving before its
 * end cancels the rest, which frees the connection.
 */
async function readText(response: Response, cutOff: Promise<never>): Promise<string | null> {
  if (!response.body) return '';
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  const whole = async (): Promise<string | null> => {
    let text = '';
    let size = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return text + decoder.decode();
      size += value.byteLength;
      if (size > MAX_ANSWER_BYTES) return null;
      text += decoder.decode(value, { stream: true });
    }
  };
  try {
    // One race over the whole read: one a chunk would keep every chunk until the call ends.
    return await Promise.race([whole(), cutOff]);
  } finally {
    void reader.cancel().catch(() => undefined);
  }
}

/** A thrown `fetch`, or a body cut off, is a timeout, the caller's cancellation, or the network. */
function failureFrom(
  provider: LlmProviderId,
  error: unknown,
  options: { timeoutMs?: number; signal?: AbortSignal },
): LlmError {
  const name = (error as { name?: unknown } | null)?.name;
  if (name === 'TimeoutError') {
    return new LlmError(
      'timeout',
      provider,
      `${provider} did not answer within ${options.timeoutMs}ms`,
      undefined,
      {
        cause: error,
      },
    );
  }
  if (name === 'AbortError' || options.signal?.aborted) {
    return new LlmError('aborted', provider, `The call to ${provider} was cancelled`, undefined, {
      cause: error,
    });
  }
  return new LlmError(
    'network',
    provider,
    `${provider} could not be reached: ${(error as Error)?.message ?? String(error)}`,
    undefined,
    { cause: error },
  );
}
