import { parseServerEvents } from './sse';
import type { ServerEvent, Transport, TransportRequest, TransportResponse } from './transport';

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
  return parseServerEvents(body);
}
