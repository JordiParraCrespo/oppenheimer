import { parseServerEvents } from './sse.js';
import type { ServerEvent, Transport, TransportRequest, TransportResponse } from './transport.js';

/** A JSON POST whose answer streams back as server-sent events, over the platform's `fetch`. */
export class HttpSseTransport implements Transport {
  readonly kind = 'http' as const;

  async send(request: TransportRequest, signal: AbortSignal): Promise<TransportResponse> {
    const response = await fetch(request.url, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        accept: 'text/event-stream',
        ...request.headers,
      },
      body: JSON.stringify(request.body),
      signal,
    });
    return {
      status: response.status,
      header: (name) => response.headers.get(name),
      events: () => eventsOf(response),
      text: () => response.text(),
    };
  }
}

function eventsOf(response: Response): AsyncIterable<ServerEvent> {
  const body = response.body;
  if (!body) return (async function* () {})();
  return parseServerEvents(chunksOf(body));
}

/**
 * The body's bytes, through its reader: not every browser can iterate a
 * `ReadableStream`. A caller that stops early cancels the body, so the
 * provider stops generating.
 */
async function* chunksOf(body: ReadableStream<Uint8Array>): AsyncGenerator<Uint8Array> {
  const reader = body.getReader();
  let ended = false;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) {
        ended = true;
        return;
      }
      yield value;
    }
  } finally {
    if (!ended) await reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
}
