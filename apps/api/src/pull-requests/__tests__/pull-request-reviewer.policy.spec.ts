import { describe, expect, it } from 'vitest';
import { reviewerStates } from '../domain/pull-request-reviewer.policy';

describe('where each reviewer stands', () => {
  it('lets a request outrank any verdict and a later comment outrank none, in first-review order', () => {
    // Breaks if a comment undoes an approval, a request loses to an old
    // review, or a re-requested reviewer jumps to the end of the list.
    const reviews = [
      { login: 'ana', state: 'APPROVED' },
      { login: 'bo', state: 'COMMENTED' },
      { login: 'ana', state: 'COMMENTED' },
      { login: 'cy', state: 'CHANGES_REQUESTED' },
      { login: 'bo', state: 'CHANGES_REQUESTED' },
      { login: 'dee', state: 'DISMISSED' },
      { login: 'author', state: 'APPROVED' },
    ];
    expect(reviewerStates(reviews, 'author', ['eve', 'cy'])).toEqual([
      { login: 'ana', state: 'approved' },
      { login: 'bo', state: 'changes_requested' },
      { login: 'cy', state: 'requested' },
      { login: 'eve', state: 'requested' },
    ]);
  });
});
