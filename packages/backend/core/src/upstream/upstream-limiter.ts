import { Logger } from '@nestjs/common';
import type { AppErrorSource } from '../errors/named-error-class';
import { Duration } from '../time/duration';
import { Time } from '../time/time';
import {
  ConcurrencyLimit,
  type ConcurrencyLimitOptions,
  ConcurrencyLimitSaturatedError,
} from './concurrency-limit';
import { type RateLimitedResponse, readRateLimit } from './rate-limit-signal';
import { UpstreamBudget, type UpstreamBudgetOptions } from './upstream-budget';
import {
  UpstreamPause,
  type UpstreamPauseOptions,
  type UpstreamPauseStore,
} from './upstream-pause';
import { upstreamRateLimited } from './upstream-rate-limited.error';

/** What `exchange` needs of a response: the status, the headers and, for a refusal, the body. */
export interface ExchangedResponse extends RateLimitedResponse {
  text(): Promise<string>;
}

/**
 * The adapter's reading of a refusal's body, for what no header says: whether
 * it was about rate, and which bucket it covers when that is not the first
 * (Google's project-wide quota against a person's own).
 */
export type RefusalReader = (errorBody: string) => { limited: boolean; bucket?: string };

export interface UpstreamLimiterOptions extends UpstreamPauseOptions, ConcurrencyLimitOptions {
  /** Calls to this system in flight from this process at once. */
  maxInFlight: number;
  /**
   * What a call's first bucket may spend a window, when the provider
   * publishes it: the limiter then stops a bucket before the provider has to.
   */
  budget?: UpstreamBudgetOptions;
}

/**
 * The one way an adapter calls a system we do not run. {@link exchange} does
 * every step, in order, so no adapter can skip one:
 *
 * 1. waits for a slot under the in-flight cap, or refuses at once when too
 *    many are waiting;
 * 2. inside the slot, refuses without calling when any of the call's buckets
 *    is paused;
 * 3. with a budget, spends the call's cost from its first bucket, and when
 *    the window cannot hold it pauses the bucket until the window ends and
 *    refuses without calling: a limit we know is kept before the provider
 *    has to refuse (and escalate);
 * 4. sends, through `fetchUpstream` in every adapter that calls over HTTP, so
 *    the slot and the deadline cover the body too;
 * 5. reads the answer (headers, and for a refusal the body through the
 *    adapter's {@link RefusalReader});
 * 6. on a refusal for rate, pauses the bucket and throws the system's
 *    rate-limit problem; on a success that spent the last call, pauses the
 *    bucket and returns;
 * 7. otherwise returns the response, with a refusal's body already read.
 *
 * Every refusal it throws is `upstreamRateLimited(error, …)`: a `429` with
 * `Retry-After`. Anything else — a network failure, a 404 — is the adapter's
 * to map, as before.
 */
export class UpstreamLimiter {
  private readonly logger = new Logger(UpstreamLimiter.name);
  private readonly pauses: UpstreamPause;
  private readonly inFlight: ConcurrencyLimit;
  private readonly budget: UpstreamBudget | null;

  constructor(
    private readonly system: string,
    private readonly error: AppErrorSource,
    store: UpstreamPauseStore | undefined,
    private readonly options: UpstreamLimiterOptions,
  ) {
    this.pauses = new UpstreamPause(system, store, options);
    this.inFlight = new ConcurrencyLimit(options.maxInFlight, options);
    this.budget = options.budget ? new UpstreamBudget(system, store, options.budget) : null;
  }

  /**
   * One call. `buckets` are what it counts against; the first is the one a
   * spent budget or an unattributed refusal pauses. `cost` is what the call
   * spends of the budget, in the provider's units (0 for a call the provider
   * does not count). A call whose `signal` aborts before it is sent leaves the
   * queue at once, spends nothing and rejects with the signal's reason; `send`
   * takes the same signal for the rest.
   */
  async exchange<R extends ExchangedResponse>(
    buckets: string | readonly string[],
    send: () => Promise<R>,
    readRefusal?: RefusalReader,
    cost = 1,
    signal?: AbortSignal,
  ): Promise<{ response: R; errorBody: string | null }> {
    const list = typeof buckets === 'string' ? [buckets] : buckets;
    try {
      return await this.inFlight.run(
        () => this.once(list, send, readRefusal, cost, signal),
        signal,
      );
    } catch (error) {
      if (!(error instanceof ConcurrencyLimitSaturatedError)) throw error;
      this.logger.warn({
        message: 'Too many upstream calls waiting; refusing',
        system: this.system,
        buckets: list,
      });
      throw upstreamRateLimited(this.error, {
        system: this.system,
        resetAt: Time.now().add(Duration.milliseconds(this.options.maxWaitMs)).toDate(),
        detail: `Too many ${this.system} requests at once; try again shortly.`,
        cause: error,
      });
    }
  }

  private async once<R extends ExchangedResponse>(
    buckets: readonly string[],
    send: () => Promise<R>,
    readRefusal: RefusalReader | undefined,
    cost: number,
    signal: AbortSignal | undefined,
  ): Promise<{ response: R; errorBody: string | null }> {
    for (const bucket of buckets) {
      const until = await this.pauses.pausedUntil(bucket);
      if (until) throw upstreamRateLimited(this.error, { system: this.system, resetAt: until });
    }
    signal?.throwIfAborted();
    if (this.budget && cost > 0) await this.spend(buckets[0], cost, this.budget);

    const response = await send();
    // A refusal's body names the problem and carries no credential; a success
    // body may (an access token), and is never read here.
    const errorBody = response.status >= 400 ? await response.text().catch(() => '') : null;
    const read = errorBody === null ? undefined : readRefusal?.(errorBody);
    const rate = readRateLimit(response, { bodyLimited: read?.limited });

    if (rate.limited) {
      const bucket = read?.bucket ?? buckets[0];
      const resetAt = await this.pauses.pause(bucket, rate.resetAt);
      this.logger.warn({
        message: 'Upstream rate limit reached; pausing calls',
        system: this.system,
        bucket,
        status: response.status,
        resetAt: resetAt.toISOString(),
        said: messageOf(errorBody),
      });
      throw upstreamRateLimited(this.error, { system: this.system, resetAt });
    }
    if (rate.remaining === 0) await this.pauses.pause(buckets[0], rate.resetAt);
    return { response, errorBody };
  }

  /**
   * Spends a call's cost from its bucket. A window that cannot hold it pauses
   * the bucket until the window ends, on every replica, and refuses the call
   * before it is sent.
   */
  private async spend(bucket: string, cost: number, budget: UpstreamBudget): Promise<void> {
    const windowEnds = await budget.spend(bucket, cost);
    if (!windowEnds) return;
    const resetAt = await this.pauses.pause(bucket, windowEnds);
    this.logger.warn({
      message: 'Upstream budget spent; pausing calls before the provider refuses them',
      system: this.system,
      bucket,
      resetAt: resetAt.toISOString(),
    });
    throw upstreamRateLimited(this.error, {
      system: this.system,
      resetAt,
      detail: `Oppenheimer keeps ${this.system} under ${budget.units} units every ${Math.round(Duration.milliseconds(budget.windowMs).toSeconds())} s per account, inside its limit; this call would pass it.`,
    });
  }
}

/** A provider's own sentence from a JSON error body, when it has one. */
function messageOf(body: string | null): string | undefined {
  if (!body) return undefined;
  try {
    const parsed = JSON.parse(body) as { message?: unknown; error?: { message?: unknown } };
    const message = parsed.message ?? parsed.error?.message;
    return typeof message === 'string' ? message : undefined;
  } catch {
    return undefined;
  }
}
