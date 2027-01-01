import { describe, expect, it } from 'vitest';
import {
  REVIEW_COMMENT_MAX,
  REVIEW_VERDICTS,
  submitPullRequestReviewSchema,
} from '../pull-request.schema.js';
import { heldAt, letters, limitsHeldBy, listOf, refusedAt } from './refused-at.spec-support.js';

describe('submitPullRequestReviewSchema', () => {
  const approvals = ['approve', 'approve_and_merge'];

  it.each(REVIEW_VERDICTS)('%s says something, unless it approves', (verdict) => {
    const refused = approvals.includes(verdict) ? [] : ['body'];
    expect(refusedAt(submitPullRequestReviewSchema, { verdict })).toEqual(refused);
    expect(refusedAt(submitPullRequestReviewSchema, { verdict, body: '  ' })).toEqual(refused);
  });

  it.each(REVIEW_VERDICTS)('%s may say it in its comment or on a line', (verdict) => {
    const comments = [{ path: 'src/a.ts', line: 1, body: 'Why?' }];
    expect(refusedAt(submitPullRequestReviewSchema, { verdict, body: 'Why?' })).toEqual([]);
    expect(refusedAt(submitPullRequestReviewSchema, { verdict, comments })).toEqual([]);
  });
});

it('holds a review to its words and its comments', () => {
  const comment = (body: string) => ({ path: 'src/a.ts', line: 1, body });
  expect(
    limitsHeldBy(submitPullRequestReviewSchema, (over) => ({
      verdict: 'comment',
      body: letters(REVIEW_COMMENT_MAX + over),
      comments: [
        comment(letters(REVIEW_COMMENT_MAX + over)),
        ...listOf(99 + over, () => comment('Why?')),
      ],
    })),
  ).toEqual(heldAt('body', 'comments.0.body', 'comments'));
});
