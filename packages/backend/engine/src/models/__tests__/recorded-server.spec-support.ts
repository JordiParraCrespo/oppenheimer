import { readFileSync } from 'node:fs';
import { createServer, type IncomingMessage, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';

/** What the server answers the next request with. */
export interface Reply {
  status?: number;
  headers?: Record<string, string>;
  body: string;
  /**
   * `whole`: the body, then the end. `hang`: the body, then nothing more,
   * the connection open (a model gone quiet). `cut`: the body, then the
   * connection destroyed before the stream said it was done.
   */
  ending?: 'whole' | 'hang' | 'cut';
}

export interface Received {
  url: string;
  headers: IncomingMessage['headers'];
  body: Record<string, unknown>;
}

/** The stream a fixture holds, as recorded. */
export function fixture(wire: string, name: string): string {
  return readFileSync(join(__dirname, 'fixtures', wire, `${name}.sse`), 'utf8');
}

export const SSE = { 'content-type': 'text/event-stream' };

/**
 * A provider on localhost that answers with a recording, written in
 * 7-byte pieces so every line and every multi-byte character lands across
 * chunk boundaries somewhere.
 */
export class RecordedServer {
  private server: Server | null = null;
  private reply: Reply = { body: '' };
  readonly received: Received[] = [];
  /** Answers whose connection the client closed before the server ended it. */
  closedEarly = 0;

  async start(): Promise<string> {
    this.server = createServer((request, response) => {
      const chunks: Buffer[] = [];
      request.on('data', (chunk: Buffer) => chunks.push(chunk));
      request.on('end', async () => {
        this.received.push({
          url: request.url ?? '',
          headers: request.headers,
          body: JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'),
        });
        const { status = 200, headers = SSE, body, ending = 'whole' } = this.reply;
        response.on('close', () => {
          if (!response.writableFinished && ending !== 'cut') this.closedEarly += 1;
        });
        response.writeHead(status, headers);
        const bytes = Buffer.from(body, 'utf8');
        for (let at = 0; at < bytes.length; at += 7) {
          response.write(bytes.subarray(at, at + 7));
          await new Promise((resolve) => setImmediate(resolve));
        }
        if (ending === 'whole') response.end();
        else if (ending === 'cut') response.destroy();
      });
    });
    await new Promise<void>((resolve) => this.server?.listen(0, '127.0.0.1', resolve));
    return `http://127.0.0.1:${(this.server.address() as AddressInfo).port}`;
  }

  answer(reply: Reply): void {
    this.reply = reply;
  }

  async stop(): Promise<void> {
    this.server?.closeAllConnections();
    await new Promise<void>((resolve) => this.server?.close(() => resolve()));
  }
}
