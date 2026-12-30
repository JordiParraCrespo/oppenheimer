import type { ModelError, ModelErrorKind } from '../models/model.errors.js';

/** What to do about a failed model call: send it again after a wait, or let the turn fail. */
export type FailoverDecision = { do: 'retry'; afterMs: number } | { do: 'give_up' };

/**
 * Decides what a failed model call does next. The adapters
 * classify the failure; this decides on the class alone. It is asked only
 * when nothing of the failed answer reached the person, so a retry never
 * shows text twice.
 */
export interface FailoverPolicy {
  /** `attempt` is how many times this call has failed so far, 1 on its first failure. */
  decide(error: ModelError, attempt: number, now: Date): FailoverDecision;
}

export interface RetryLimits {
  /** Retries per kind; a kind not named is never retried. */
  retries: Partial<Record<ModelErrorKind, number>>;
  /** The first wait; each next one doubles, up to `maxDelayMs`. */
  baseDelayMs: number;
  /** The longest backoff, spread included. A dated rate limit is bounded by `maxWaitMs` instead. */
  maxDelayMs: number;
  /**
   * The longest wait for a rate limit the provider dated. Past it the turn
   * fails as rate limited with that time, and the caller waits for it.
   */
  maxWaitMs: number;
  /** A number in [0, 1) that spreads the waits, so many turns do not retry at once. */
  random: () => number;
}

/**
 * Our numbers: a few retries in well under a minute and a half, where
 * Claude Code makes up to ten and OpenClaw eight in 90 s. A turn is a
 * person waiting, and a limit that lasts longer is the caller's to wait
 * out, with the reset time the error carries.
 */
export const DEFAULT_RETRY_LIMITS: RetryLimits = {
  retries: { rate_limited: 4, overloaded: 3, network: 4 },
  baseDelayMs: 1_000,
  maxDelayMs: 30_000,
  maxWaitMs: 60_000,
  random: Math.random,
};

/**
 * Retries what may be sent again (`ModelError.retryable`: a rate limit, an
 * overloaded provider, a dropped connection; never an account out of
 * credit, nor a stream that had handed out a tool call), with doubling
 * waits, or until the time a rate limit names.
 */
export class RetryFailoverPolicy implements FailoverPolicy {
  private readonly limits: RetryLimits;

  constructor(limits: Partial<RetryLimits> = {}) {
    this.limits = { ...DEFAULT_RETRY_LIMITS, ...limits };
  }

  decide(error: ModelError, attempt: number, now: Date): FailoverDecision {
    const allowed = this.limits.retries[error.kind] ?? 0;
    if (!error.retryable || attempt > allowed) return { do: 'give_up' };
    if (error.kind === 'rate_limited' && error.resetAt) {
      const wait = error.resetAt.getTime() - now.getTime();
      if (wait > this.limits.maxWaitMs) return { do: 'give_up' };
      if (wait > 0) return { do: 'retry', afterMs: wait };
    }
    const backoff = Math.min(this.limits.baseDelayMs * 2 ** (attempt - 1), this.limits.maxDelayMs);
    const jittered = Math.round(backoff * (0.8 + 0.4 * this.limits.random()));
    return { do: 'retry', afterMs: Math.min(jittered, this.limits.maxDelayMs) };
  }
}
