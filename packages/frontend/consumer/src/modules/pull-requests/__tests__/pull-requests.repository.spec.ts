import {
  heyApiSdk,
  type PullRequestQueueResponseDto,
  type PullRequestRowDto,
} from '@oppenheimer/api-client';
import { AppError } from '@oppenheimer/frontend-core/kernel';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ok, refused } from '../../../__tests__/sdk-answers';
import { PullRequestsRepository } from '../pull-requests.repository';

vi.mock('@oppenheimer/api-client', () => ({ heyApiSdk: { findPullRequests: vi.fn() } }));

/**
 * The Inbox lists every pull request waiting on the reader, and `GET /pulls`
 * answers a page at a time. A queue read as its first page alone dropped
 * the rest without a word; a page that fails after the first keeps what was
 * read and says the walk stopped short; `syncing` reaches the screen so a
 * queue still being read from GitHub is never drawn as an empty one.
 */

function row(number: number): PullRequestRowDto {
  return {
    installationId: 'inst-1',
    githubRepoId: 7,
    repository: 'acme/api',
    number,
    title: `PR ${number}`,
    author: 'ana',
    authorKind: 'person',
    headRef: 'fix',
    scope: 'requested',
    lane: 'quick',
    laneReason: { code: 'small_change', lines: 3, files: 1 },
    additions: 2,
    deletions: 1,
    checks: 'unavailable',
    mergeable: false,
    blocker: 'checks_unavailable',
    waitingSeconds: 60,
    draft: false,
    htmlUrl: `https://github.com/acme/api/pull/${number}`,
    checksRefusal: 'forbidden',
    unread: [],
    headSha: 'abc',
  };
}

function page(
  numbers: number[],
  at: number,
  totalPages: number,
  over: Partial<PullRequestQueueResponseDto> = {},
) {
  return ok({
    data: numbers.map(row),
    meta: { total: 250, page: at, limit: 100, totalPages },
    scopes: { all: 250, mine: 0, requested: 250, watching: 0 },
    lanes: { quick: 250, medium: 0, deep: 0 },
    readyToMerge: 0,
    withConflicts: 0,
    oldestWaitingSeconds: 60,
    viewerLogin: 'ana',
    unreadable: [],
    syncing: false,
    syncedAt: '2026-12-19T10:00:00.000Z',
    ...over,
  });
}

describe('PullRequestsRepository.queue', () => {
  let repository: PullRequestsRepository;

  beforeEach(() => {
    vi.clearAllMocks();
    repository = new PullRequestsRepository();
  });

  it('walks every page of the scope at the largest page size, each row once', async () => {
    vi.mocked(heyApiSdk.findPullRequests)
      .mockResolvedValueOnce(page([1, 2], 1, 3))
      // Row 2 was pushed onto the next page while the walk read.
      .mockResolvedValueOnce(page([2, 3], 2, 3))
      .mockResolvedValueOnce(page([4], 3, 3));

    const queue = await repository.queue('requested');

    expect(queue.items.map((pull) => pull.number)).toEqual([1, 2, 3, 4]);
    expect(queue).toMatchObject({ total: 250, stoppedShort: null, syncing: false });
    expect(queue.syncedAt).toEqual(new Date('2026-12-19T10:00:00.000Z'));
    expect(
      vi.mocked(heyApiSdk.findPullRequests).mock.calls.map(([options]) => options?.query),
    ).toEqual([
      { scope: 'requested', page: 1, limit: 100 },
      { scope: 'requested', page: 2, limit: 100 },
      { scope: 'requested', page: 3, limit: 100 },
    ]);
  });

  it('reads a row nothing holds: no blocker and no refusal is null, as the API answers it', async () => {
    const clear: PullRequestRowDto = {
      ...row(1),
      checks: 'passing',
      mergeable: true,
      blocker: null,
      checksRefusal: null,
    };
    vi.mocked(heyApiSdk.findPullRequests).mockResolvedValueOnce(page([], 1, 1, { data: [clear] }));

    const [pull] = (await repository.queue('requested')).items;

    expect(pull).toMatchObject({ blocker: null, checksRefusal: null });
  });

  it('keeps the rows it read when a later page fails, and says it stopped short', async () => {
    vi.mocked(heyApiSdk.findPullRequests)
      .mockResolvedValueOnce(page([1, 2], 1, 2))
      .mockResolvedValueOnce(refused(500));

    const queue = await repository.queue('mine');

    expect(queue.items.map((pull) => pull.number)).toEqual([1, 2]);
    expect(queue.stoppedShort).toMatchObject({ code: 'PULLS_CLIENT_010' });
  });

  it('fails the read when the first page fails, and carries syncing as GitHub left it', async () => {
    vi.mocked(heyApiSdk.findPullRequests).mockResolvedValueOnce(refused(500));
    await expect(repository.queue('mine')).rejects.toBeInstanceOf(AppError);

    vi.mocked(heyApiSdk.findPullRequests).mockResolvedValueOnce(
      page([], 1, 0, { syncing: true, syncedAt: null }),
    );
    await expect(repository.queue('mine')).resolves.toMatchObject({
      items: [],
      syncing: true,
      syncedAt: null,
    });
  });
});
