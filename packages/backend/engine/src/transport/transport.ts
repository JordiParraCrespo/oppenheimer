/** One server-sent event: its `event:` name when the server gave one, and its data. */
export interface ServerEvent {
  event: string | null;
  data: string;
}

export interface TransportRequest {
  url: string;
  headers: Readonly<Record<string, string>>;
  /** Sent as JSON. */
  body: unknown;
}

export interface TransportResponse {
  status: number;
  /** A response header by name, case-insensitive; null when absent. */
  header(name: string): string | null;
  /** The body as server events. Read at most once, and only this or `text`. */
  events(): AsyncIterable<ServerEvent>;
  /** The whole body as text: an error's, or a stream that answered plain JSON. */
  text(): Promise<string>;
}

/**
 * How an adapter's request reaches the provider and its events come back.
 * The adapters never call `fetch` themselves, so the WebSocket transport
 * (OpenAI Responses) slots in beside HTTP without touching them.
 *
 * `send` rejects when no answer came (the network, or `signal`); an answer
 * of any status resolves. Reading `events()` rejects the same way when the
 * connection drops mid-stream.
 */
export interface Transport {
  readonly kind: 'http' | 'websocket';
  send(request: TransportRequest, signal: AbortSignal): Promise<TransportResponse>;
}
