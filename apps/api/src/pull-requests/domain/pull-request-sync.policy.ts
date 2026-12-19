/**
 * When the stored pull requests of a watched repository are read from GitHub
 * again, and how long a webhook's refresh waits. GitHub stays the source: a
 * webhook says something moved, and the read that follows is what is stored.
 */

const SECOND = 1000;
const MINUTE = 60 * SECOND;

/** A repository answered whole is reconciled again after this: what webhooks missed comes back by then. */
export const RECONCILE_INTERVAL_MS = 5 * MINUTE;
/** A read the budget cut short comes back for the rest soon, as the queue's reads used to. */
const PARTIAL_RETRY_MS = 15 * SECOND;
/** GitHub's secondary limits last minutes: asking sooner only earns the refusal again. */
const RATE_LIMITED_RETRY_MS = 15 * MINUTE;
/** How long a claimed reconcile holds its repository before the tick may claim it again. */
export const RECONCILE_LEASE_MS = 2 * MINUTE;
/** How many repositories one tick claims; the rest wait for the next tick. */
export const RECONCILE_BATCH = 50;

/**
 * A snapshot whose parts are all read is cached for half a minute under its
 * `updated_at`, and a check finishing does not move that: a refresh for a
 * check waits until the cached answer is gone, or it would store the checks
 * as they were. Anything else changes `updated_at`, so it reads fresh at once.
 */
const CHECKS_SETTLE_MS = 35 * SECOND;
/** Webhooks come in bursts (a push is `synchronize`, then the suites): one read after the burst. */
const BURST_SETTLE_MS = 5 * SECOND;

export type GithubRefusalCode = 'forbidden' | 'not_found' | 'rate_limited' | 'failed';

/** How one reconcile of a repository ended. */
export type ReconcileOutcome =
  | { kind: 'whole' }
  /** The budget ran out before every pull request was filled: the rest come on the next read. */
  | { kind: 'partial' }
  | { kind: 'refused'; refusal: GithubRefusalCode };

/** What one reconcile came to: the repository dropped, read, or what GitHub refused. */
export type ReconcileResult = 'unwatched' | 'whole' | 'partial' | GithubRefusalCode;

/** When the repository is reconciled next, after this outcome. */
export function nextReconcileAt(outcome: ReconcileOutcome, now: Date): Date {
  const wait =
    outcome.kind === 'whole'
      ? RECONCILE_INTERVAL_MS
      : outcome.kind === 'partial'
        ? PARTIAL_RETRY_MS
        : outcome.refusal === 'rate_limited'
          ? RATE_LIMITED_RETRY_MS
          : RECONCILE_INTERVAL_MS;
  return new Date(now.getTime() + wait);
}

/**
 * Whether a refusal says the repository is gone for this reader (no access, or
 * no such repository), so its stored rows go: anything else is GitHub saying
 * "not now", and what was stored stays until it answers.
 */
export function isGoneRefusal(refusal: GithubRefusalCode): boolean {
  return refusal === 'forbidden' || refusal === 'not_found';
}

/** What a webhook said moved on a pull request, in the words the refresh's wait needs. */
export type PullRequestTouchReason = 'pull' | 'review' | 'checks';

/** How long a refresh waits after the webhook that asked for it. */
export function refreshDelayMs(reason: PullRequestTouchReason): number {
  return reason === 'checks' ? CHECKS_SETTLE_MS : BURST_SETTLE_MS;
}
