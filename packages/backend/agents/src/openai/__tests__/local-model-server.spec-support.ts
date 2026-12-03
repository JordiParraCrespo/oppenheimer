/**
 * A local server that answers an engine's requests with scripted SSE bodies,
 * for the specs that run the real Agents SDK against it (the Responses API's
 * stream and Chat Completions'). Each test gets a fresh server with the
 * replies `initial` returns; what the SDK sent is kept in `requests`.
 */
import { createServer, type IncomingHttpHeaders, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, beforeAll, beforeEach } from 'vitest';

/**
 * The engine imports the Agents SDK on its first turn. Cold, under a parallel
 * `turbo test`, that import alone took 20-30s, which ran past each turn's
 * 20s abort signal and the test's own timeout: the turn came back as a bare
 * `done`. `beforeAll` pays for the import once, with its own budget, so a
 * turn's time is only the turn's.
 */
const SDK_IMPORT_MS = 120_000;
export const TURN_MS = 30_000;

export interface LocalRequest {
  url?: string;
  authorization?: string;
  headers: IncomingHttpHeaders;
  body: Record<string, unknown>;
}

export interface LocalModelServer {
  /** The base URL the engine is pointed at, ending in `path`. */
  baseUrl: string;
  requests: LocalRequest[];
  /** The bodies still to answer with, in order; a test may replace them. */
  replies: string[];
}

export function useLocalModelServer(
  path: string,
  initial: () => string[],
  /** Headers for the answer to the `count`th request, beside the stream's type. */
  headersFor: (count: number) => Record<string, string> = () => ({}),
): LocalModelServer {
  const local: LocalModelServer = { baseUrl: '', requests: [], replies: [] };
  let server: Server;

  beforeAll(async () => {
    await Promise.all([import('@openai/agents'), import('openai')]);
  }, SDK_IMPORT_MS);

  beforeEach(async () => {
    local.requests = [];
    local.replies = initial();
    server = createServer((req, res) => {
      let body = '';
      req.on('data', (chunk) => {
        body += chunk;
      });
      req.on('end', () => {
        local.requests.push({
          url: req.url,
          authorization: req.headers.authorization,
          headers: req.headers,
          body: JSON.parse(body),
        });
        res.writeHead(200, {
          'content-type': 'text/event-stream',
          ...headersFor(local.requests.length),
        });
        res.end(local.replies.shift());
      });
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    local.baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}${path}`;
  });

  afterEach(async () => {
    await new Promise((resolve) => server.close(resolve));
  });

  return local;
}
