import type { IncomingMessage, Server, ServerResponse } from 'node:http';
import { setTimeout as delay } from 'node:timers/promises';
import {
  type BeforeApplicationShutdown,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
} from '@nestjs/common';
import { HttpAdapterHost } from '@nestjs/core';
import { Duration } from '@oppenheimer/backend-core';

/** The most a stop waits for the requests being answered. */
const DRAIN_MS = Duration.seconds(4).toMilliseconds();

const POLL_MS = 25;

/**
 * Lets the requests being answered finish when the process is told to stop:
 * new connections are refused at once, so a proxy moves to another replica,
 * and what is left is waited for.
 *
 * A server that only closes waits for every connection, and an event stream,
 * a runner's link or an open terminal never ends by itself, so the stop would
 * never get past it. Those are not waited for: `forceCloseConnections`
 * (`main.ts`) cuts what is still open right after this, and they redial.
 *
 * In `beforeApplicationShutdown`, the last phase in which the queues, Redis
 * and the database a request needs are all still open.
 */
@Injectable()
export class HttpDrainAdapter implements OnApplicationBootstrap, BeforeApplicationShutdown {
  /** `DRAIN_MS`; a field only so a test can shorten it. */
  drainMs = DRAIN_MS;
  private readonly logger = new Logger(HttpDrainAdapter.name);
  private readonly answering = new Set<ServerResponse>();

  constructor(private readonly adapterHost: HttpAdapterHost) {}

  onApplicationBootstrap(): void {
    this.server?.on('request', (_request: IncomingMessage, response: ServerResponse) => {
      this.answering.add(response);
      response.once('close', () => this.answering.delete(response));
    });
  }

  async beforeApplicationShutdown(): Promise<void> {
    const server = this.server;
    if (!server?.listening) return;
    server.close();
    const until = performance.now() + this.drainMs;
    while (this.unfinished() > 0 && performance.now() < until) await delay(POLL_MS);
    const cut = this.unfinished();
    if (cut > 0) {
      this.logger.warn({ message: 'Stopping with requests still being answered', requests: cut });
    }
  }

  /** The requests being answered, event streams aside. */
  private unfinished(): number {
    return [...this.answering].filter((response) => !isEventStream(response)).length;
  }

  /** Null in an application that serves no HTTP. */
  private get server(): Server | null {
    const server = this.adapterHost.httpAdapter?.getHttpServer?.() as Server | undefined;
    return typeof server?.on === 'function' ? server : null;
  }
}

function isEventStream(response: ServerResponse): boolean {
  return String(response.getHeader('content-type') ?? '').startsWith('text/event-stream');
}
