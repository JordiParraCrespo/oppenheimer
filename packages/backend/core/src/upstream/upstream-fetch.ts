import type { ExchangedResponse } from './upstream-limiter';

export interface UpstreamFetchLimits {
  /** The whole call: the connection, the headers and the last byte of the body. */
  timeoutMs: number;
  /** The most of a body that is kept; one that is longer is refused whole. */
  maxBytes: number;
  /** The caller's own cancellation, beside the deadline. */
  signal?: AbortSignal;
  /** The `fetch` to send with, for an adapter that takes one; the platform's otherwise. */
  fetch?: typeof globalThis.fetch;
}

/** What became of a body: read whole, past its cap, or lost on the way. */
type Body =
  | { kind: 'read'; bytes: Buffer }
  | { kind: 'too_large'; maxBytes: number }
  | { kind: 'failed'; error: unknown };

/**
 * An answer whose body is already in memory, or already known not to be.
 * The status and the headers stand either way, so a limiter still reads the
 * rate they name; a body that never came whole throws only when it is read.
 */
export class UpstreamAnswer implements ExchangedResponse {
  constructor(
    readonly status: number,
    readonly headers: Headers,
    private readonly body: Body,
  ) {}

  get ok(): boolean {
    return this.status >= 200 && this.status < 300;
  }

  /** Whether the body passed its cap, for an adapter that says so in its own words. */
  get tooLarge(): boolean {
    return this.body.kind === 'too_large';
  }

  /** The body; throws what cut it off (a deadline, a cancellation, a dropped connection) or its size. */
  bytes(): Buffer {
    switch (this.body.kind) {
      case 'read':
        return this.body.bytes;
      case 'too_large':
        // allow(plain-error): the adapter that reads the body answers with its own code, or asks `tooLarge` first
        throw new Error(`the answer is over ${this.body.maxBytes} bytes`);
      case 'failed':
        throw this.body.error;
    }
  }

  /** {@link bytes} as UTF-8, a byte-order mark dropped, as `Response.text()` reads it. */
  async text(): Promise<string> {
    return new TextDecoder().decode(this.bytes());
  }
}

/**
 * How an adapter sends inside `UpstreamLimiter.exchange`: one `fetch`, its
 * body read before it answers. That is what makes the limiter's slot cover
 * the whole call and `timeoutMs` a total deadline, and what bounds the
 * memory an answer takes. It rejects only when no answer came; what a status
 * or a body means stays with the adapter. Nothing is sent twice.
 */
export async function fetchUpstream(
  url: string | URL,
  init: Omit<RequestInit, 'signal'>,
  limits: UpstreamFetchLimits,
): Promise<UpstreamAnswer> {
  refuseUnsendable(url, init.headers);
  const deadline = AbortSignal.timeout(limits.timeoutMs);
  const signal = limits.signal ? AbortSignal.any([limits.signal, deadline]) : deadline;
  const send = limits.fetch ?? globalThis.fetch;
  const cut = cutBy([deadline, limits.signal]);
  try {
    const response = await firstOf(send(url, { ...init, signal }), cut.off);
    return new UpstreamAnswer(
      response.status,
      response.headers,
      await readBody(response, limits.maxBytes, cut.off),
    );
  } finally {
    cut.release();
  }
}

/**
 * Rejects with the reason of the first of `signals` to abort. Node's `fetch`
 * keeps only a weak hold on the signal it is given, so a body that stalls after
 * the headers could outlive its deadline: the wait is ended here as well.
 */
function cutBy(signals: (AbortSignal | undefined)[]): { off: Promise<never>; release(): void } {
  const listening = new AbortController();
  const off = new Promise<never>((_resolve, reject) => {
    for (const signal of signals) {
      const cut = () => reject(signal?.reason);
      if (signal?.aborted) cut();
      signal?.addEventListener('abort', cut, { once: true, signal: listening.signal });
    }
  });
  // It may reject with nobody waiting: between two reads, or beside a `fetch` that threw first.
  off.catch(() => undefined);
  return { off, release: () => listening.abort() };
}

/**
 * What `fetch` itself refuses to send, refused here first: its own error
 * quotes the header or the URL whole, and an adapter's error is logged and
 * told to the caller, a malformed key included.
 */
function refuseUnsendable(url: string | URL, headers: RequestInit['headers']): void {
  const address = String(url);
  // allow(plain-error): the adapter that sends it folds every failure to send onto its own code
  if (!URL.canParse(address)) throw new TypeError('the address is not a valid URL');
  const { username, password } = new URL(address);
  // allow(plain-error): the adapter folds this one onto its own code as well
  if (username || password) throw new TypeError('the address carries credentials');
  try {
    new Headers(headers);
  } catch {
    // allow(lost-cause): what `Headers` throws quotes the value it refused, which can be a key
    // allow(plain-error): the adapter folds this one onto its own code as well
    throw new TypeError('a request header holds a character that cannot be sent');
  }
}

/** The answer, or the cut; one that comes after the cut is dropped, which frees its connection. */
async function firstOf(sent: Promise<Response>, cutOff: Promise<never>): Promise<Response> {
  try {
    return await Promise.race([sent, cutOff]);
  } catch (error) {
    sent.then((late) => late.body?.cancel()).catch(() => undefined);
    throw error;
  }
}

/** The body up to `maxBytes`; past it, or announced past it, the rest is cancelled, which frees the connection. */
async function readBody(
  response: Response,
  maxBytes: number,
  cutOff: Promise<never>,
): Promise<Body> {
  if (!response.body) return { kind: 'read', bytes: Buffer.alloc(0) };
  const reader = response.body.getReader();
  const drop = () => void reader.cancel().catch(() => undefined);
  const refuse = (): Body => {
    drop();
    return { kind: 'too_large', maxBytes };
  };
  const whole = async (): Promise<Body> => {
    if (Number(response.headers.get('content-length')) > maxBytes) return refuse();
    const chunks: Uint8Array[] = [];
    let size = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return { kind: 'read', bytes: Buffer.concat(chunks, size) };
      size += value.byteLength;
      if (size > maxBytes) return refuse();
      chunks.push(value);
    }
  };
  try {
    // One race over the whole read: one a chunk would keep every chunk until the call ends.
    return await Promise.race([whole(), cutOff]);
  } catch (error) {
    drop();
    return { kind: 'failed', error };
  }
}
