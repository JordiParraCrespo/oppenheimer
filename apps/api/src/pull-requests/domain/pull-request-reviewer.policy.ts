/** A review that counts as a reviewer's say: dismissals and pending drafts are not one. */
export type ReviewVerdict = 'APPROVED' | 'CHANGES_REQUESTED' | 'COMMENTED';

/** Where a reviewer stands: their latest verdict, or a request still waiting on them. */
export type ReviewerState = 'approved' | 'changes_requested' | 'commented' | 'requested';

const STATE_OF: Record<ReviewVerdict, ReviewerState> = {
  APPROVED: 'approved',
  CHANGES_REQUESTED: 'changes_requested',
  COMMENTED: 'commented',
};

/**
 * Each reviewer's latest verdict, keyed by login in the order they first
 * reviewed. Reviews come oldest first; an approval or a change request
 * replaces whatever came before, a comment counts only for a reviewer who
 * has said nothing else, and the author's own reviews are left out.
 */
export function verdictsByReviewer(
  reviews: readonly { login: string; state: string }[],
  authorLogin: string,
): Map<string, ReviewVerdict> {
  const byReviewer = new Map<string, ReviewVerdict>();
  for (const review of reviews) {
    if (review.login === authorLogin) continue;
    if (review.state === 'APPROVED' || review.state === 'CHANGES_REQUESTED')
      byReviewer.set(review.login, review.state);
    else if (review.state === 'COMMENTED' && !byReviewer.has(review.login))
      byReviewer.set(review.login, 'COMMENTED');
  }
  return byReviewer;
}

/**
 * Who stands where on a pull request: each reviewer's latest verdict, except
 * that an outstanding request names its reviewer as `requested`, since GitHub
 * asks again after a review. A reviewer keeps the place of their first
 * review; a requested reviewer who never reviewed comes after everyone who did.
 */
export function reviewerStates(
  reviews: readonly { login: string; state: string }[],
  authorLogin: string,
  requestedReviewers: readonly string[],
): { login: string; state: ReviewerState }[] {
  const states = new Map<string, ReviewerState>();
  for (const [login, verdict] of verdictsByReviewer(reviews, authorLogin))
    states.set(login, STATE_OF[verdict]);
  for (const login of requestedReviewers) states.set(login, 'requested');
  return [...states.entries()].map(([login, state]) => ({ login, state }));
}
