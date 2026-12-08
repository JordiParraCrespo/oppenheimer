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

  it('orders the queue deepest lane first, and the longest wait first within a lane', () => {
    const row = mapper.toRow(snapshot([]), 'ana', NOW);
    const at = (number: number, lane: 'deep' | 'medium' | 'quick', waitingSeconds: number) => ({
      ...row,
      scope: 'mine' as const,
      number,
      lane,
      waitingSeconds,
    });
    const queue = mapper.toQueue(
      [at(1, 'quick', 90_000), at(2, 'deep', 60), at(3, 'medium', 600), at(4, 'deep', 7_200)],
      'mine',
      'ana',
      [],
    );
    expect(queue.items.map((item) => item.number)).toEqual([4, 2, 3, 1]);
    // The oldest wait is the queue's, not the first row's.
    expect(queue.oldestWaitingSeconds).toBe(90_000);
  });

  it('answers every scope on the all queue, and counts it beside the three scopes', () => {
    const row = mapper.toRow(snapshot([]), 'ana', NOW);
    const rows = [
      { ...row, number: 1, scope: 'mine' as const },
      { ...row, number: 2, scope: 'requested' as const },
      { ...row, number: 3, scope: 'watching' as const },
    ];
    const all = mapper.toQueue(rows, 'all', 'ana', []);
    expect(all.items.map((item) => item.number).sort()).toEqual([1, 2, 3]);
    expect(all.scopes).toEqual({ all: 3, mine: 1, requested: 1, watching: 1 });
    // A scope still narrows to its own rows.
    expect(mapper.toQueue(rows, 'mine', 'ana', []).items.map((item) => item.number)).toEqual([1]);
  });
});
