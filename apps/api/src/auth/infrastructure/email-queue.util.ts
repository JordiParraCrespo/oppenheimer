import { Logger, type OnApplicationShutdown } from '@nestjs/common';
import { loggedError } from '@oppenheimer/backend-core';
import { QUEUE_NAMES } from '@oppenheimer/shared';
import { Queue } from 'bullmq';
import { EMAIL_JOB_OPTIONS } from '../../config/queue-options.config';
import { redisConfigFromEnv, redisConnectionOptions } from '../../config/redis.config';
import { authFaultLog, emailNotEnqueuedLog } from './auth-log.util';

/**
 * The producer side of the email queue for the Better Auth instance; the
 * consumer is the `EmailProcessor` worker in `QueueModule`. Better Auth cannot
 * inject the `@nestjs/bullmq` queue (see `dispatchFromAuthHook`), so its hooks
 * reach this one at module scope, in the API and in a script alike.
 *
 * The BullMQ queue, and with it the Redis connection, is built by the first
 * email, so importing the auth config connects to nothing. Closing is final: an
 * email that comes after it is refused rather than reopening a connection that
 * nothing would close. `AuthModule` provides this instance, so Nest closes it
 * with the application, after the HTTP server; a script without Nest calls
 * `closeAuthConnections`.
 */
export class AuthEmailQueue implements OnApplicationShutdown {
  private queue: Queue | undefined;
  private closing: Promise<void> | undefined;

  async add(name: string, data: Record<string, unknown>): Promise<void> {
    // allow(plain-error): it closes after the HTTP server, so no request is left to be told
    if (this.closing) throw new Error('The auth email queue is closed');
    this.queue ??= openEmailQueue();
    await this.queue.add(name, data);
  }

  close(): Promise<void> {
    this.closing ??= this.queue?.close() ?? Promise.resolve();
    return this.closing;
  }

  /** A close that Redis fails is logged: rejecting would skip what Nest has yet to shut down. */
  async onApplicationShutdown(): Promise<void> {
    await this.close().catch(logConnectionError);
  }
}

export const emailQueue = new AuthEmailQueue();

function openEmailQueue(): Queue {
  const queue = new Queue(QUEUE_NAMES.EMAIL, {
    // Read from the environment rather than `ConfigService`, which a hook
    // cannot inject; the same parse as the `redis` section, so the two cannot
    // disagree about where Redis is.
    connection: redisConnectionOptions(redisConfigFromEnv()),
    // Job options are per producer: the same ones as the DI-registered queue.
    defaultJobOptions: EMAIL_JOB_OPTIONS,
    // The first email may come while Redis is down. By default BullMQ holds an
    // `add` until the first connection is ready, however long that takes; with
    // these it goes to ioredis at once and fails after its usual retries, as it
    // does on a connection that dropped. The version check would wait as well,
    // and the worker's connection makes it.
    skipWaitingForReady: true,
    skipVersionCheck: true,
  });

  // A BullMQ queue is an EventEmitter, so an `error` from its Redis connection —
  // a restart, a failover, a dropped idle socket — is an unhandled `error` event
  // and would take the process down. The queue reconnects on its own, so log and
  // carry on.
  queue.on('error', logConnectionError);
  return queue;
}

function logConnectionError(error: unknown): void {
  new Logger('EmailQueue').warn(authFaultLog('Redis connection error', loggedError(error)));
}

/**
 * Enqueue an email without letting a queue failure reach the caller.
 *
 * For sign-up hooks the enqueue is genuinely best-effort: Better Auth does not
 * await the hook, so a rejection here escapes as an unhandled rejection rather
 * than failing anything a user would see. Handlers that *should* surface the
 * failure to the caller keep awaiting `emailQueue.add` directly.
 */
export async function enqueueEmailBestEffort(
  name: string,
  data: Record<string, unknown>,
): Promise<void> {
  try {
    await emailQueue.add(name, data);
  } catch (error) {
    new Logger('EmailQueue').warn(
      emailNotEnqueuedLog({ jobName: name, error: loggedError(error) }),
    );
  }
}
