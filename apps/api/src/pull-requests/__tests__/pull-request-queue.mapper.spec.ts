import { Duration } from '@oppenheimer/backend-core';
import { describe, expect, it } from 'vitest';
import { storedPullRequestOf } from '../application/stored-pull-request.factory';
import { PullRequestOrmEntity } from '../database/pull-request.orm-entity';
import type {
  PullRequestQueueFilter,
  PullRequestTally,
} from '../database/pull-request.repository.port';
import { PullRequestQueueMapper } from '../database/pull-request-queue.mapper';
import { PullRequestQueueResponseMapper } from '../dtos/pull-request-queue-response.mapper';
import { ORG, openSnapshot, storedPull } from './stored-pull-request.spec-support';

/**
 * The stored queue's page: the counts its controls draw, how fresh it says it
 * is, and the row each stored pull request becomes.
 */

const NOW = new Date('2026-12-19T12:00:00Z');
const mapper = new PullRequestQueueMapper();
const responseMapper = new PullRequestQueueResponseMapper();

const filter = (over: Partial<PullRequestQueueFilter> = {}): PullRequestQueueFilter => ({
  queue: 'mine',
  page: 1,
  limit: 25,
  githubRepoIds: [42, 43],
  viewerLogin: 'ana',
  ...over,
});

const tally = (over: Partial<PullRequestTally>): PullRequestTally => ({
  scope: 'mine',
  lane: 'quick',
  count: 1,
  ready: 0,
  conflicts: 0,
  oldestOpenedAt: new Date('2026-12-19T11:00:00Z'),
  ...over,
});

const synced = [
  { githubRepoId: 42, syncedAt: new Date('2026-12-19T11:58:00Z'), refusal: null, unread: false },
  { githubRepoId: 43, syncedAt: new Date('2026-12-19T11:50:00Z'), refusal: null, unread: false },
];

describe('a page of the stored queue', () => {
  it('counts every scope, and the asked scope’s lanes, ready, conflicts and oldest wait', () => {
    const queue = responseMapper.toQueue({
      page: {
        rows: [],
        total: 3,
        gaps: [],
        tallies: [
          tally({ scope: 'mine', lane: 'deep', count: 2, ready: 1, conflicts: 1 }),
          tally({
            scope: 'mine',
            lane: 'quick',
            count: 1,
            oldestOpenedAt: new Date('2026-12-19T10:00:00Z'),
          }),
          tally({
            scope: 'watching',
            lane: 'medium',
            count: 4,
            ready: 4,
            oldestOpenedAt: new Date('2026-12-01T00:00:00Z'),
          }),
        ],
      },
      syncs: synced,
      filter: filter(),
      now: NOW,
    });

    expect(queue.scopes).toEqual({ all: 7, mine: 3, requested: 0, watching: 4 });
    expect(queue.lanes).toEqual({ deep: 2, medium: 0, quick: 1 });
    expect(queue.readyToMerge).toBe(1);
    expect(queue.withConflicts).toBe(1);
    // The watching scope's older wait is not the mine queue's.
    expect(queue.oldestWaitingSeconds).toBe(7_200);
    expect(queue.meta).toEqual({ total: 3, page: 1, limit: 25, totalPages: 1 });
  });

  it('says it is syncing while a watched repository has never been read whole, not that it is empty', () => {
    const queue = responseMapper.toQueue({
      page: { rows: [], total: 0, tallies: [], gaps: [] },
      // 43 has no sync row yet: as unread as one with no answer.
      syncs: [synced[0] as (typeof synced)[number]],
      filter: filter(),
      now: NOW,
    });

    expect(queue.syncing).toBe(true);
    expect(queue.syncedAt).toBeNull();
  });

  it('says how fresh it is by the stalest repository, and what GitHub refused, once each', () => {
    const queue = responseMapper.toQueue({
      page: {
        rows: [],
        total: 0,
        tallies: [],
        gaps: [
          { what: 'checks', refusal: 'forbidden' },
          { what: 'files', refusal: 'failed' },
        ],
      },
      syncs: [
        synced[0] as (typeof synced)[number],
        {
          githubRepoId: 43,
          syncedAt: new Date('2026-12-19T11:50:00Z'),
          refusal: 'rate_limited',
          unread: false,
        },
      ],
      filter: filter(),
      now: NOW,
    });

    expect(queue.syncing).toBe(false);
    expect(queue.syncedAt).toBe('2026-12-19T11:50:00.000Z');
    expect(queue.unreadable).toEqual([
      { what: 'repository', refusal: 'rate_limited' },
      { what: 'checks', refusal: 'forbidden' },
      { what: 'files', refusal: 'failed' },
    ]);
  });

  it('says a pull request GitHub listed but whose reads kept failing was not read, though no row carries the gap', () => {
    // Given up on with nothing stored, it left no trace: the queue drew a
    // repository read whole and no warning while GitHub listed one it never read.
    const queue = responseMapper.toQueue({
      page: { rows: [], total: 0, tallies: [], gaps: [] },
      syncs: [
        synced[0] as (typeof synced)[number],
        { ...(synced[1] as (typeof synced)[number]), unread: true },
      ],
      filter: filter(),
      now: NOW,
    });

    expect(queue.unreadable).toEqual([{ what: 'pull_requests', refusal: 'failed' }]);
  });

  it('draws a stored row with its wait, its gaps and whose it is', () => {
    const row = responseMapper.toRow(
      storedPull(7, {
        headRef: 'oppenheimer/tidy',
        gaps: [
          { what: 'checks', refusal: 'rate_limited' },
          { what: 'reviews', refusal: 'failed' },
        ],
      }),
      'mine',
      NOW,
    );

    expect(row).toMatchObject({
      number: 7,
      scope: 'mine',
      authorKind: 'session',
      checksRefusal: 'rate_limited',
      unread: ['reviews'],
      waitingSeconds: Duration.days(1).toSeconds(),
    });
  });
});

describe('a snapshot stored', () => {
  it('keeps the lane and blocker the live row decides, and the parts GitHub refused', () => {
    const snapshot = openSnapshot(9, { additions: 900, deletions: 200 });
    const stored = storedPullRequestOf(
      ORG,
      { ...snapshot, reviews: { value: null, refusal: 'forbidden' } },
      NOW,
    );

    expect(stored).toMatchObject({
      organizationId: ORG,
      number: 9,
      lane: 'deep',
      laneReason: { code: 'large_change', lines: 1100 },
      blocker: null,
      gaps: [{ what: 'reviews', refusal: 'forbidden' }],
      openedAt: new Date('2026-12-18T12:00:00Z'),
      closedAt: null,
      syncedAt: NOW,
    });
  });
});

describe('a stored row read back', () => {
  const rowWith = (laneReason: Record<string, unknown>) =>
    Object.assign(new PullRequestOrmEntity(), {
      ...mapper.toPersistence(storedPull(9, { additions: 900, deletions: 200 })),
      laneReason,
    });

  it('keeps the reason it was stored with', () => {
    const reason = { code: 'risky_path', path: 'auth/' };
    expect(mapper.toDomain(rowWith(reason)).laneReason).toEqual(reason);
  });

  // Regression: a reason a newer release stored reached the console as one it cannot word.
  it('reads a reason this release does not know as size alone', () => {
    expect(mapper.toDomain(rowWith({ code: 'touches_billing' })).laneReason).toEqual({
      code: 'large_change',
      lines: 1100,
    });
  });
});
