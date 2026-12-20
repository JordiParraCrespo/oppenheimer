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
 * A walk not finished in one pass comes back for the rest after this. A pass
 * spends five fills of about four requests each, and lists a stretch (10
 * pages) only when none is left to fill, which is once per 1,000 pull
 * requests on REST. On the REST fallback, where every pull request is filled,
 * one repository costs at most about 20 requests a minute, some 1,200 of an
 * installation's 5,000 an hour (`pull-requests.md`, "the queue is stored").
 */
const PARTIAL_RETRY_MS = MINUTE;
/** How often the due repositories are claimed: a due one waits at most this past its time. */
export const RECONCILE_TICK_MS = 15 * SECOND;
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
  /** The walk has more to list or read: the rest come on the next pass. */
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

/** An open pull request a walk listed but has not read whole yet: a later pass reads it without listing it again. */
export interface PendingPull {
  number: number;
  /** GitHub's `updated_at` as listed. */
  updatedAt: string;
  /** How many of its reads failed; absent until one has. */
  failures?: number;
}

/**
 * How many times a pull request's read may fail before the walk gives up on it
 * for this walk, keeping its stored row: one that always fails must not keep
 * the walk from ending.
 */
export const MAX_FILL_FAILURES = 3;

/** What a pass leaves to read: the pending pull requests, the ones given up on, and whether GitHub said "not now". */
export interface PendingAfter {
  pending: PendingPull[];
  givenUp: number[];
  rateLimited: boolean;
}

/**
 * The walk's pending reads after a pass. One the budget did not reach stays,
 * and so does one GitHub refused for its rate limit, which also stops the
 * walk until the limit resets. One whose read failed stays until it has
 * failed `MAX_FILL_FAILURES` times. One GitHub says is gone or forbidden
 * leaves: the queue says what was not read.
 */
export function pendingAfter(
  previous: readonly PendingPull[],
  unfilled: readonly { number: number; updatedAt: string }[],
  refused: readonly { number: number; updatedAt: string; refusal: GithubRefusalCode }[],
): PendingAfter {
  const failuresOf = new Map(previous.map((pull) => [pull.number, pull.failures ?? 0]));
  const kept = (number: number, updatedAt: string, failures: number): PendingPull =>
    failures > 0 ? { number, updatedAt, failures } : { number, updatedAt };
  const pending: PendingPull[] = [];
  const givenUp: number[] = [];
  let rateLimited = false;
  for (const pull of refused) {
    const failures = failuresOf.get(pull.number) ?? 0;
    if (pull.refusal === 'rate_limited') {
      rateLimited = true;
      pending.push(kept(pull.number, pull.updatedAt, failures));
    } else if (pull.refusal === 'failed') {
      if (failures + 1 >= MAX_FILL_FAILURES) givenUp.push(pull.number);
      else pending.push(kept(pull.number, pull.updatedAt, failures + 1));
    }
  }
  for (const pull of unfilled) {
    pending.push(kept(pull.number, pull.updatedAt, failuresOf.get(pull.number) ?? 0));
  }
  return { pending, givenUp, rateLimited };
}

/**
 * A walk over a repository's open pull requests, oldest first, that can take
 * more than one pass: where its listing resumes (`WALK_LISTED` once it has
 * listed them all), when it began, and what it listed that is still to read.
 * None of it is set while no walk is under way.
 */
export interface RepositoryWalk {
  cursor: string | null;
  startedAt: Date | null;
  pending: PendingPull[];
}

/** The cursor of a walk that has listed every open pull request: only its pending reads are left. */
export const WALK_LISTED = 'listed';
/**
 * The same, for a walk whose listing resumed from a REST page (`r:<page>`).
 * A page is an offset: a pull request closed between two stretches moves the
 * rest up, and resuming a page early covers only a hundred of those, so the
 * list can have missed one still open. Such a walk sweeps nothing.
 */
export const WALK_LISTED_BY_OFFSET = 'listed:offset';
/** How the REST listing's cursor starts (`r:<page>`); GraphQL's (`g:<cursor>`) is a keyset, safe across removals. */
const OFFSET_CURSOR = 'r:';

/** Whether the walk has listed every open pull request, whichever way it listed them. */
export function isWalkListed(cursor: string | null): boolean {
  return cursor === WALK_LISTED || cursor === WALK_LISTED_BY_OFFSET;
}

export const IDLE_WALK: RepositoryWalk = { cursor: null, startedAt: null, pending: [] };

/** What one pass of the walk does with what it read. */
export interface WalkStep {
  outcome: 'whole' | 'partial';
  /** Set only once the walk listed and read every open pull request: what is older than this goes. */
  sweepBefore: Date | null;
  /** Where the next pass resumes. */
  walk: RepositoryWalk;
}

/**
 * The walk after one pass, given where its listing stood before the pass
 * (`resumedFrom`), where it now stands (`next`) and what is left to read. It ends once
 * it has listed every open pull request and read each, and only then sweeps
 * what it did not list since it began: a listing cut short is not the list.
 * Nor is one that resumed from a REST page (`WALK_LISTED_BY_OFFSET`): what it
 * did not list stays until a GraphQL walk or a webhook removes it. A REST
 * listing read in one stretch, its pages seconds apart, still sweeps.
 */
export function walkStepOf(input: {
  startedAt: Date;
  resumedFrom: string | null;
  /** Where the listing stands after the pass. */
  next: string | null;
  pending: PendingPull[];
}): WalkStep {
  const cursor =
    input.next === WALK_LISTED && input.resumedFrom?.startsWith(OFFSET_CURSOR)
      ? WALK_LISTED_BY_OFFSET
      : input.next;
  if (isWalkListed(cursor) && input.pending.length === 0) {
    const sweepBefore = cursor === WALK_LISTED ? input.startedAt : null;
    return { outcome: 'whole', sweepBefore, walk: IDLE_WALK };
  }
  return {
    outcome: 'partial',
    sweepBefore: null,
    walk: { cursor, startedAt: input.startedAt, pending: input.pending },
  };
}

/** What a stored row holds of GitHub's answer: its version, and when it was last read whole. */
export interface StoredVersion {
  githubUpdatedAt: Date;
  readAt: Date;
}

/**
 * How long a pull request read whole stays fresh enough for a walk to skip it
 * at an unchanged version. GitHub moves no `updated_at` when checks finish or
 * mergeability is computed, so a version match alone kept a stale blocker for
 * good; reading every one again each walk, every 5 minutes or so, spent the
 * installation's shared bucket on the REST fallback, where each costs about 4
 * requests. A change GitHub does not version is picked up within about 20
 * minutes, three reads an hour (`pull-requests.md`, "the queue is stored").
 */
export const READ_FRESH_MS = 15 * MINUTE;

/**
 * Whether the pull request was read whole at its listed version earlier in
 * this walk, or within `READ_FRESH_MS` before it began: one that was is not
 * read again.
 */
export function isReadFresh(
  stored: StoredVersion | undefined,
  listedUpdatedAt: string,
  walkStartedAt: Date,
): boolean {
  return (
    stored !== undefined &&
    stored.readAt.getTime() >= walkStartedAt.getTime() - READ_FRESH_MS &&
    stored.githubUpdatedAt.getTime() >= Date.parse(listedUpdatedAt)
  );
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
