/**
 * When the stored pull requests of a watched repository are read from GitHub
 * again, and how long a webhook's refresh waits. GitHub stays the source: a
 * webhook says something moved, and the read that follows is what is stored.
 */

const SECOND = 1000;
const MINUTE = 60 * SECOND;

/** A repository answered whole is reconciled again after this: what webhooks missed comes back by then. */
export const RECONCILE_INTERVAL_MS = 5 * MINUTE;
/**
 * A pass the fill budget or the walk's stretch cut short comes back for the
 * rest soon. Each pass stores what it filled and the next skips what is
 * stored at its listed version, so the walk moves on whatever the snapshot
 * cache kept meanwhile.
 */
const PARTIAL_RETRY_MS = 15 * SECOND;
/** How often the due repositories are claimed: no oftener than the soonest retry, or it waits for the tick. */
export const RECONCILE_TICK_MS = PARTIAL_RETRY_MS;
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
  /** The budget or the walk's stretch ran out first: the rest come on the next pass. */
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
 * A walk over a repository's open pull requests, oldest first, that can take
 * more than one pass: where it resumes, and when it began. Neither is set
 * while no walk is under way.
 */
export interface RepositoryWalk {
  cursor: string | null;
  startedAt: Date | null;
}

/** What one pass of the walk does with what it read. */
export interface WalkStep {
  outcome: 'whole' | 'partial';
  /** Set only once the walk listed every open pull request: what is older than this goes. */
  sweepBefore: Date | null;
  /** Where the next pass resumes. */
  walk: RepositoryWalk;
}

/**
 * The walk after one pass. A stretch with pull requests the budget could not
 * fill is read again (what this pass filled is skipped then); a stretch filled
 * whole moves on to `next`; the stretch that reaches the end with nothing
 * left to fill finishes the walk, which sweeps what was not listed since it
 * began. Nothing is swept before that: a listing cut short is not the list.
 */
export function walkStepOf(input: {
  walk: RepositoryWalk;
  passStartedAt: Date;
  deferred: number;
  next: string | null;
}): WalkStep {
  const began = input.walk.startedAt ?? input.passStartedAt;
  if (input.deferred > 0) {
    return {
      outcome: 'partial',
      sweepBefore: null,
      walk: { cursor: input.walk.cursor, startedAt: began },
    };
  }
  if (input.next) {
    return {
      outcome: 'partial',
      sweepBefore: null,
      walk: { cursor: input.next, startedAt: began },
    };
  }
  return { outcome: 'whole', sweepBefore: began, walk: { cursor: null, startedAt: null } };
}

/** Whether the stored row already holds GitHub's answer at the listed `updated_at`, or a newer one. */
export function isStoredAt(stored: Date | undefined, listedUpdatedAt: string): boolean {
  return stored !== undefined && stored.getTime() >= Date.parse(listedUpdatedAt);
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
