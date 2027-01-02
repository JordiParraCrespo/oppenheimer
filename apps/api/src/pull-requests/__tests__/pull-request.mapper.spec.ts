import { describe, expect, it } from 'vitest';
import type { PullRequestSnapshot } from '../../github/application/pull-requests/pull-request-access.port';
import type {
  GithubPullRequestReview,
  GithubTimelineItem,
} from '../../github/infrastructure/github-pulls.port';
import { analyticsWindow } from '../domain/pull-request-analytics.policy';
import type { WatchedRepositoryDto } from '../dtos/pull-request.response.dto';
import { PullRequestLiveAnalyticsResponseMapper } from '../dtos/pull-request-live-analytics-response.mapper';
import { PullRequestResponseMapper } from '../dtos/pull-request-response.mapper';

/**
 * A part GitHub did not give is not an empty part: unread files are not a
 * tiny, safe change, and unread reviews are not "nobody reviewed it".
 */
const NOW = new Date('2026-10-06T12:00:00Z');

type Part = 'files' | 'checks' | 'reviews';

function snapshot(missing: Part[]): PullRequestSnapshot {
  return {
    repository: {
      kind: 'installation',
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
      authorIsBot: false,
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
  const mapper = new PullRequestResponseMapper();
  const live = new PullRequestLiveAnalyticsResponseMapper();

  it('says which parts are unread and never puts unread files in the quick lane', () => {
    const row = mapper.toRow(snapshot(['files', 'reviews']), 'ana', NOW);
    expect(row.unread).toEqual(['files', 'reviews']);
    expect(row.lane).toBe('medium');
    expect(row.laneReason).toEqual({ code: 'files_unread', lines: 4 });
  });

  it('leaves unread reviews and unread files out of the review figures and the lane mix', () => {
    const analytics = (closed: PullRequestSnapshot) =>
      live.toAnalytics({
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
    const read = live.toAnalytics({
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
      live.toUnreadable([
        {
          repository,
          snapshots: [],
          deferred: 0,
          gaps: [
            { what: 'checks', refusal: 'forbidden' },
            { what: 'checks', refusal: 'forbidden' },
          ],
        },
        {
          repository,
          snapshots: [],
          deferred: 0,
          gaps: [{ what: 'pull_requests', refusal: 'rate_limited' }],
        },
      ]),
    ).toEqual([
      { what: 'checks', refusal: 'forbidden' },
      { what: 'pull_requests', refusal: 'rate_limited' },
    ]);
  });
});

/** The whole answer as the wire carries it, so a figure that moves owner keeps its value. */
describe('the JSON the console reads', () => {
  const mapper = new PullRequestResponseMapper();
  const live = new PullRequestLiveAnalyticsResponseMapper();
  const pullOf = (number: number, over: Partial<PullRequestSnapshot['pull']>) => ({
    ...snapshot([]).pull,
    number,
    htmlUrl: `https://github.com/acme/xrp/pull/${number}`,
    ...over,
  });
  const open = (
    number: number,
    over: Partial<PullRequestSnapshot['pull']>,
  ): PullRequestSnapshot => ({
    ...snapshot([]),
    pull: pullOf(number, { state: 'open', merged: false, mergedAt: null, closedAt: null, ...over }),
    reviews: {
      value: [{ id: 1, login: 'ana', state: 'APPROVED', submittedAt: '2026-10-06T11:00:00Z' }],
      refusal: null,
    },
  });

  it('draws a quarter by the week, each pull request counted once', () => {
    const merged = { ...snapshot([]), pull: pullOf(7, { headRef: 'oppenheimer/tidy' }) };
    const earlier = {
      ...snapshot(['files']),
      pull: pullOf(8, { createdAt: '2026-06-01T00:00:00Z', mergedAt: '2026-06-02T00:00:00Z' }),
    };
    // Opened in the first bar's week but before the period: in no bar.
    const beforeFrom = pullOf(9, { createdAt: '2026-07-07T00:00:00Z', mergedAt: null });
    const analytics = live.toAnalytics({
      range: 'quarter',
      window: analyticsWindow('quarter', NOW),
      open: [
        open(1, { draft: true, createdAt: '2026-10-06T06:00:00Z' }),
        open(2, { mergeable: false, createdAt: '2026-10-06T10:00:00Z' }),
        open(3, { mergeableState: 'dirty', createdAt: '2026-10-06T08:00:00Z' }),
        open(4, {}),
      ],
      closed: [merged, earlier, merged],
      counted: [merged.pull, beforeFrom],
      viewerLogin: 'ana',
      now: NOW,
      complete: false,
      unreadable: [{ what: 'files', refusal: 'forbidden' }],
    });
    expect(JSON.parse(JSON.stringify(analytics))).toMatchInlineSnapshot(`
      {
        "bucket": "week",
        "complete": false,
        "created": {
          "previous": 2,
          "value": 5,
        },
        "days": [
          {
            "created": 0,
            "date": "2026-07-06",
            "merged": 0,
          },
          {
            "created": 0,
            "date": "2026-07-13",
            "merged": 0,
          },
          {
            "created": 0,
            "date": "2026-07-20",
            "merged": 0,
          },
          {
            "created": 0,
            "date": "2026-07-27",
            "merged": 0,
          },
          {
            "created": 0,
            "date": "2026-08-03",
            "merged": 0,
          },
          {
            "created": 0,
            "date": "2026-08-10",
            "merged": 0,
          },
          {
            "created": 0,
            "date": "2026-08-17",
            "merged": 0,
          },
          {
            "created": 0,
            "date": "2026-08-24",
            "merged": 0,
          },
          {
            "created": 0,
            "date": "2026-08-31",
            "merged": 0,
          },
          {
            "created": 0,
            "date": "2026-09-07",
            "merged": 0,
          },
          {
            "created": 0,
            "date": "2026-09-14",
            "merged": 0,
          },
          {
            "created": 0,
            "date": "2026-09-21",
            "merged": 0,
          },
          {
            "created": 2,
            "date": "2026-09-28",
            "merged": 0,
          },
          {
            "created": 3,
            "date": "2026-10-05",
            "merged": 1,
          },
        ],
        "from": "2026-07-08T12:00:00.000Z",
        "lanes": [
          {
            "lane": "deep",
            "previous": 0,
            "value": 0,
          },
          {
            "lane": "medium",
            "previous": 0,
            "value": 0,
          },
          {
            "lane": "quick",
            "previous": 0,
            "value": 1,
          },
        ],
        "merged": {
          "previous": 1,
          "value": 1,
        },
        "project": null,
        "range": "quarter",
        "reviewedByYou": {
          "previous": 0,
          "value": 6,
        },
        "timeToMerge": {
          "previous": 24,
          "value": 24,
        },
        "to": "2026-10-06T12:00:00.000Z",
        "unreadable": [
          {
            "refusal": "forbidden",
            "what": "files",
          },
        ],
        "waitForReview": {
          "previous": 3024,
          "value": 5,
        },
        "waitForReviewAgents": {
          "previous": null,
          "value": 12,
        },
        "waitForReviewPeople": {
          "previous": 3024,
          "value": 4,
        },
        "waiting": [
          {
            "medianHours": 3,
            "reason": "conflicts",
            "value": 2,
          },
          {
            "medianHours": 6,
            "reason": "draft",
            "value": 1,
          },
        ],
      }
    `);
  });

  it('details a pull request with its folders most-touched first', () => {
    const detail = mapper.toDetail(
      {
        ...open(5, { headRef: 'oppenheimer/tidy', mergeable: null, requestedReviewers: ['cy'] }),
        files: { value: ['README.md', 'src/a.ts', 'docs/a.md', 'src/b/c.ts'], refusal: null },
      },
      'ana',
      NOW,
      [],
    );
    expect(JSON.parse(JSON.stringify(detail))).toMatchInlineSnapshot(`
      {
        "additions": 3,
        "author": "bo",
        "authorKind": "session",
        "baseRef": "main",
        "blocker": null,
        "body": "",
        "changedFiles": 1,
        "checkCounts": {
          "failed": 0,
          "failing": [],
          "passed": 1,
          "pending": 0,
          "state": "passing",
          "total": 1,
        },
        "checks": "passing",
        "checksRefusal": null,
        "ciFindings": [],
        "deletions": 1,
        "draft": false,
        "folders": [
          "src/",
          "/",
          "docs/",
        ],
        "fromFork": false,
        "gates": [
          {
            "id": "checks",
            "state": "done",
          },
          {
            "id": "conflicts",
            "state": "pending",
          },
          {
            "id": "merge",
            "state": "pending",
          },
        ],
        "githubRepoId": 1,
        "headRef": "oppenheimer/tidy",
        "headSha": "abc",
        "htmlUrl": "https://github.com/acme/xrp/pull/5",
        "installationId": "inst",
        "lane": "quick",
        "laneReason": {
          "code": "small_change",
          "files": 4,
          "lines": 4,
        },
        "mergeable": true,
        "number": 5,
        "repository": "acme/xrp",
        "reviewers": [
          {
            "login": "ana",
            "state": "approved",
          },
          {
            "login": "cy",
            "state": "requested",
          },
        ],
        "scope": "mine",
        "state": "open",
        "title": "Tidy the auth guard",
        "unread": [],
        "viewerLogin": "ana",
        "waitingSeconds": 172800,
      }
    `);
  });
});

/**
 * Who the briefing names as reviewers, and in what state. Characterizes the
 * precedence the reviewer policy owns, read through the mapper that draws it.
 */
describe('the reviewers a briefing names', () => {
  const mapper = new PullRequestResponseMapper();
  const open = (
    reviews: Pick<GithubPullRequestReview, 'login' | 'state'>[] | null,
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
  const reviewersOf = (s: PullRequestSnapshot) => mapper.toDetail(s, 'ana', NOW, []).reviewers;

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
      [],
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

describe('the answers a pull request is only a part of', () => {
  const mapper = new PullRequestResponseMapper();

  it('pages the watched repositories as they were read', () => {
    const rows: WatchedRepositoryDto[] = [
      {
        installationId: null,
        githubRepoId: 42,
        fullName: 'acme/api',
        private: true,
        watching: false,
      },
    ];
    expect(mapper.toWatchPage({ rows, total: 41 }, { page: 2, limit: 20 })).toStrictEqual({
      data: [
        {
          installationId: null,
          githubRepoId: 42,
          fullName: 'acme/api',
          private: true,
          watching: false,
        },
      ],
      meta: { page: 2, limit: 20, total: 41, totalPages: 3 },
    });
  });
});

describe('an item of a pull request’s timeline', () => {
  const mapper = new PullRequestResponseMapper();
  const item = { id: 'i-1', login: 'bo', at: '2026-10-05T12:00:00Z' };
  const said = { insider: true, body: 'Looks right' };

  // Breaks when a commit loses its message, or an event is drawn with words nobody wrote.
  it.each<[GithubTimelineItem, string | null]>([
    [{ ...item, kind: 'comment', ...said }, 'Looks right'],
    [{ ...item, kind: 'review', state: 'approved', ...said }, 'Looks right'],
    [{ ...item, kind: 'commit', sha: 'abc', message: 'Tidy the guard' }, 'Tidy the guard'],
    [{ ...item, kind: 'event', event: 'merged', subject: null }, null],
  ])('says what $kind holds', (shown, body) => {
    expect(mapper.toActivity(shown)).toMatchObject({ kind: shown.kind, body });
  });
});
