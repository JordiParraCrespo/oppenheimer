import type { PullRequestSnapshot } from '../../github/application/pull-requests/pull-request-access.port';
import {
  checkStateOf,
  latestVerdicts,
  type MergeBlocker,
  type MergeFacts,
  mergeBlocker,
} from '../domain/pull-request-merge.policy';

/** The facts a merge is decided on, out of what GitHub answered for one pull request. */
export function mergeFactsOf(snapshot: PullRequestSnapshot): MergeFacts {
  const { pull } = snapshot;
  return {
    draft: pull.draft,
    merged: pull.merged,
    state: pull.state,
    mergeable: pull.mergeable,
    mergeableState: pull.mergeableState,
    checks: checkStateOf(snapshot.checks.value),
    verdicts: latestVerdicts(snapshot.reviews.value ?? [], pull.authorLogin),
  };
}

/** What holds the pull request: the queue, the detail and the waiting breakdown name the same thing. */
export function blockerOf(snapshot: PullRequestSnapshot): MergeBlocker | null {
  return mergeBlocker(mergeFactsOf(snapshot));
}
