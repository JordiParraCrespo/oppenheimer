import { describe, expect, it } from 'vitest';
import type { PullRequestSnapshot } from '../../github/application/pull-request-access.port';
import { analyticsWindow } from '../domain/pull-request-analytics.policy';
import { PullRequestMapper } from '../pull-request.mapper';

/**
 * A part GitHub did not give is not an empty part: unread files are not a
 * tiny, safe change, and unread reviews are not "nobody reviewed it".
 */
const NOW = new Date('2026-10-06T12:00:00Z');

type Part = 'files' | 'checks' | 'reviews';

function snapshot(missing: Part[]): PullRequestSnapshot {
  return {
    repository: {
      installationId: 'inst',
      githubRepoId: 1,
      name: 'xrp',
      fullName: 'acme/xrp',
      defaultBranch: 'main',
      private: true,
    },
    pull: {
      number: 7,
      title: 'Tidy the auth guard',
      htmlUrl: 'https://github.com/acme/xrp/pull/7',
      authorLogin: 'bo',
      draft: false,
      state: 'closed',
      merged: true,
      mergedAt: '2026-10-05T12:00:00Z',
      headRef: 'tidy',
      headSha: 'abc',
      baseRef: 'main',
      createdAt: '2026-10-04T12:00:00Z',
      updatedAt: '2026-10-05T12:00:00Z',
      closedAt: '2026-10-05T12:00:00Z',
      requestedReviewers: [],
      nodeId: 'PR_7',
      body: '',
      additions: 3,
      deletions: 1,
      changedFiles: 1,
      mergeable: true,
      mergeableState: 'clean',
      fromFork: false,
    },
    files: missing.includes('files')
      ? { value: null, refusal: 'forbidden' }
      : { value: ['README.md'], refusal: null },
    checks: missing.includes('checks')
      ? { value: null, refusal: 'forbidden' }
      : { value: { state: 'passing', total: 1, passed: 1, failed: 0, pending: 0 }, refusal: null },
    reviews: missing.includes('reviews')
      ? { value: null, refusal: 'failed' }
      : {
          value: [{ id: 1, login: 'ana', state: 'APPROVED', submittedAt: '2026-10-05T00:00:00Z' }],
          refusal: null,
        },
  };
}

describe('a pull request read in part', () => {
  const mapper = new PullRequestMapper();

  it('says which parts are unread and never puts unread files in the quick lane', () => {
    const row = mapper.toRow(snapshot(['files', 'reviews']), 'ana', NOW);
    expect(row.unread).toEqual(['files', 'reviews']);
    expect(row.lane).toBe('medium');
    expect(row.laneReason).toEqual({ code: 'files_unread', lines: 4 });
  });

  it('leaves unread reviews and unread files out of the review figures and the lane mix', () => {
    const analytics = (closed: PullRequestSnapshot) =>
      mapper.toAnalytics({
        range: 'week',
        window: analyticsWindow('week', NOW),
        open: [],
        closed: [closed],
        // The figures count listings; this read filled the one it has.
        counted: [closed.pull],
        viewerLogin: 'ana',
        now: NOW,
        complete: true,
        unreadable: [],
      });

    const read = analytics(snapshot([]));
    expect(read.reviewedByYou.value).toBe(1);
    expect(read.waitForReview.value).toBe(12);
    expect(read.lanes.find((lane) => lane.lane === 'quick')?.value).toBe(1);

    const unread = analytics(snapshot(['files', 'reviews']));
    expect(unread.merged.value).toBe(1);
    expect(unread.reviewedByYou.value).toBe(0);
    expect(unread.waitForReview.value).toBeNull();
    expect(unread.lanes.every((lane) => lane.value === 0)).toBe(true);
  });

  it('puts every pull request of a zoned today in its one bar, so the bar is the figure', () => {
    // 18:00 on Dec 5 in Los Angeles; both merged that local day, one before UTC midnight.
    const now = new Date('2026-12-06T02:00:00Z');
    const pull = (number: number, mergedAt: string) => ({
      ...snapshot([]).pull,
      number,
      nodeId: `PR_${number}`,
      htmlUrl: `https://github.com/acme/xrp/pull/${number}`,
      createdAt: mergedAt,
      mergedAt,
      closedAt: mergedAt,
    });
    const counted = [pull(1, '2026-12-05T20:00:00Z'), pull(2, '2026-12-06T01:00:00Z')];
    const read = mapper.toAnalytics({
      range: 'today',
      window: analyticsWindow('today', now, 'America/Los_Angeles'),
      open: [],
      closed: [],
      counted,
      viewerLogin: 'ana',
      now,
      complete: true,
      unreadable: [],
    });
    expect(read.merged.value).toBe(2);
    expect(read.created.value).toBe(2);
    expect(read.days).toEqual([{ date: '2026-12-05', created: 2, merged: 2 }]);
  });

  it('holds a pull request whose checks GitHub would not show: it is never ready to merge', () => {
    const row = mapper.toRow(
      {
        ...snapshot(['checks']),
        pull: { ...snapshot([]).pull, state: 'open', merged: false, mergedAt: null },
      },
      'ana',
      NOW,
    );
    expect(row.checks).toBe('unavailable');
    expect(row.checksRefusal).toBe('forbidden');
    expect(row.blocker).toBe('checks_unavailable');
  });

  it('names each gap once, with the refusal GitHub gave', () => {
    const repository = snapshot([]).repository;
    expect(
      mapper.toUnreadable([
        {
          repository,
          snapshots: [],
          gaps: [
            { what: 'checks', refusal: 'forbidden' },
            { what: 'checks', refusal: 'forbidden' },
          ],
        },
        { repository, snapshots: [], gaps: [{ what: 'pull_requests', refusal: 'rate_limited' }] },
      ]),
    ).toEqual([
      { what: 'checks', refusal: 'forbidden' },
      { what: 'pull_requests', refusal: 'rate_limited' },
    ]);
  });
});

/**
 * Who the briefing names as reviewers, and in what state. Characterizes the
 * precedence the reviewer policy owns, read through the mapper that draws it.
 */
describe('the reviewers a briefing names', () => {
  const mapper = new PullRequestMapper();
  const open = (
    reviews: { login: string; state: string }[] | null,
    requestedReviewers: string[] = [],
  ): PullRequestSnapshot => {
    const base = snapshot(reviews === null ? ['reviews'] : []);
    return {
      ...base,
      pull: { ...base.pull, state: 'open', merged: false, mergedAt: null, requestedReviewers },
      reviews:
        reviews === null
          ? base.reviews
          : {
              value: reviews.map((review, index) => ({
                id: index + 1,
                ...review,
                submittedAt: '2026-10-05T00:00:00Z',
              })),
              refusal: null,
            },
    };
  };
  const reviewersOf = (s: PullRequestSnapshot) => mapper.toDetail(s, 'ana', NOW).reviewers;

  it('keeps each reviewer’s last approval or change request, and a later comment never undoes it', () => {
    const detail = mapper.toDetail(
      open([
        { login: 'ana', state: 'APPROVED' },
        { login: 'ana', state: 'COMMENTED' },
        { login: 'cy', state: 'COMMENTED' },
        { login: 'cy', state: 'CHANGES_REQUESTED' },
        { login: 'cy', state: 'COMMENTED' },
        { login: 'dee', state: 'CHANGES_REQUESTED' },
        { login: 'dee', state: 'APPROVED' },
        { login: 'eve', state: 'COMMENTED' },
        { login: 'eve', state: 'COMMENTED' },
      ]),
      'ana',
      NOW,
    );
    expect(detail.reviewers).toEqual([
      { login: 'ana', state: 'approved' },
      { login: 'cy', state: 'changes_requested' },
      { login: 'dee', state: 'approved' },
      { login: 'eve', state: 'commented' },
    ]);
    // The queue reads the same verdicts: cy's change request still holds the merge.
    expect(detail.blocker).toBe('changes_requested');
  });

  it('leaves out the author’s own reviews, dismissals and pending drafts', () => {
    expect(
      reviewersOf(
        open([
          { login: 'bo', state: 'APPROVED' },
          { login: 'cy', state: 'DISMISSED' },
          { login: 'dee', state: 'PENDING' },
          { login: 'eve', state: 'COMMENTED' },
        ]),
      ),
    ).toEqual([{ login: 'eve', state: 'commented' }]);
  });

  it('names an outstanding request over an earlier review, in the place that review took', () => {
    expect(
      reviewersOf(
        open(
          [
            { login: 'ana', state: 'CHANGES_REQUESTED' },
            { login: 'cy', state: 'APPROVED' },
          ],
          ['zed', 'ana'],
        ),
      ),
    ).toEqual([
      { login: 'ana', state: 'requested' },
      { login: 'cy', state: 'approved' },
      { login: 'zed', state: 'requested' },
    ]);
  });

  it('names no one when nobody reviewed and nobody was asked', () => {
    expect(reviewersOf(open([]))).toEqual([]);
  });

  it('names only the requests when GitHub refused the reviews', () => {
    expect(reviewersOf(open(null, ['cy']))).toEqual([{ login: 'cy', state: 'requested' }]);
  });
});
