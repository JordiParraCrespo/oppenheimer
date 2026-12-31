import { ConfigService } from '@nestjs/config';
import { describe, expect, it, vi } from 'vitest';
import { memoryCacheFake } from '../../../__tests__/cache-fake.spec-support';
import { githubPullsFake, listed } from '../../__tests__/github-ports.spec-support';
import type { WorkspaceRepository } from '../../application/pull-requests/pull-request-access.port';
import { snapshotKey } from '../../application/pull-requests/pull-request-cache.policy';
import { PullRequestSnapshotResolver } from '../../application/pull-requests/pull-request-snapshot.resolver';
import { type GithubFetch, GithubHttp } from '../github-http.adapter';
import { GithubPullsAdapter } from '../github-pulls.adapter';
import type { GithubCredential, GithubPullRequestDetail } from '../github-pulls.port';

/**
 * The regression: a head's checks were read from the first page of its check
 * runs and of its commit statuses alone, so a failure after it was dropped and
 * the pull request read as passing. Its checks are now every one GitHub has,
 * or a refused part; never some of them as all of them.
 *
 * The adapter runs over a `fetch` double that pages as GitHub does, and the
 * snapshot resolver over the adapter, because what a reader sees of a refusal
 * is the resolver's.
 */

const API = 'https://api.github.com';
const COMMIT = '/repos/acme/api/commits/abc123';
const CREDENTIAL: GithubCredential = { token: 'inst-token', bucket: 'installation:1' };

type ListName = 'check-runs' | 'status';
/** One page as GitHub answers it; what is left out is worked out from the whole list. */
interface PageAnswer {
  status?: number;
  body?: unknown;
  headers?: Record<string, string>;
}
interface GithubList {
  items: unknown[];
  /** What GitHub says the list holds, when that is not what its pages hold. */
  total?: number | null;
  /** The pages answered some other way, by number. */
  pages?: Record<number, PageAnswer>;
}

const run = (name: string, conclusion: string | null = 'success') => ({
  name,
  status: conclusion ? 'completed' : 'in_progress',
  conclusion,
});
const status = (context: string, state = 'success') => ({ context, state });
const runs = (count: number) => Array.from({ length: count }, (_, i) => run(`run-${i + 1}`));
const statuses = (count: number) =>
  Array.from({ length: count }, (_, i) => status(`status-${i + 1}`));

/** GitHub's two lists for one head, paged by `per_page` and `page` with a `Link` to the next. */
function githubWith(lists: Partial<Record<ListName, GithubList>>) {
  const calls: { list: ListName; page: number; authorization: string | null }[] = [];
  const impl = vi.fn<GithubFetch>(async (input, init) => {
    const url = new URL(String(input));
    const name = url.pathname.slice(COMMIT.length + 1);
    if (!url.pathname.startsWith(`${COMMIT}/`) || (name !== 'check-runs' && name !== 'status')) {
      throw new Error(`${url.pathname} was requested, and this test did not expect it`);
    }
    const page = Number(url.searchParams.get('page') ?? 1);
    // GitHub's own default, which a request that forgets `per_page` gets.
    const size = Number(url.searchParams.get('per_page') ?? 30);
    calls.push({
      list: name,
      page,
      authorization: new Headers(init?.headers).get('authorization'),
    });

    const list = lists[name] ?? { items: [] };
    const items = list.items.slice((page - 1) * size, page * size);
    const total = list.total === undefined ? list.items.length : list.total;
    const answer = list.pages?.[page] ?? {};
    const headers = new Headers(answer.headers);
    if (page * size < list.items.length && !headers.has('link')) {
      url.searchParams.set('page', String(page + 1));
      headers.set('link', `<${url}>; rel="next"`);
    }
    const body = answer.body ?? {
      ...(total === null ? {} : { total_count: total }),
      [name === 'status' ? 'statuses' : 'check_runs']: items,
    };
    return new Response(JSON.stringify(body), { status: answer.status ?? 200, headers });
  });
  const adapter = new GithubPullsAdapter(
    new GithubHttp(new ConfigService({ 'githubApp.apiBaseUrl': 'https://api.github.com' }), impl),
  );
  return {
    adapter,
    calls,
    pagesOf: (name: ListName) => calls.filter((c) => c.list === name).map((c) => c.page),
    read: () => adapter.readChecks(CREDENTIAL, 'acme/api', 'abc123'),
  };
}

describe('a head whose checks run past one page', () => {
  it('fails on the 101st check run, named', async () => {
    const github = githubWith({ 'check-runs': { items: [...runs(100), run('e2e', 'failure')] } });

    await expect(github.read()).resolves.toEqual({
      state: 'failing',
      total: 101,
      passed: 100,
      failed: 1,
      pending: 0,
      failing: [{ name: 'e2e', url: null, title: null, summary: null }],
    });
    expect(github.pagesOf('check-runs')).toEqual([1, 2]);
  });

  it('fails on a commit status after the first page', async () => {
    const github = githubWith({
      'check-runs': { items: runs(3) },
      status: { items: [...statuses(100), status('deploy/preview', 'failure')] },
    });

    const checks = await github.read();

    expect(checks).toMatchObject({ state: 'failing', total: 104, failed: 1 });
    expect(checks.failing?.map((check) => check.name)).toEqual(['deploy/preview']);
    expect(github.pagesOf('status')).toEqual([1, 2]);
  });

  it('is still running while a check after the first page is', async () => {
    const github = githubWith({ 'check-runs': { items: [...runs(100), run('e2e', null)] } });

    await expect(github.read()).resolves.toMatchObject({ state: 'running', pending: 1 });
  });

  it('sends every page with the credential it was given', async () => {
    const github = githubWith({
      'check-runs': { items: runs(101) },
      status: { items: statuses(101) },
    });

    await github.read();

    expect(github.calls).toHaveLength(4);
    expect(new Set(github.calls.map((call) => call.authorization))).toEqual(
      new Set(['Bearer inst-token']),
    );
  });
});

describe('a head whose checks end with a page', () => {
  it('asks once for each list when both pages are exactly full', async () => {
    const github = githubWith({
      'check-runs': { items: runs(100) },
      status: { items: statuses(100) },
    });

    await expect(github.read()).resolves.toMatchObject({ state: 'passing', total: 200 });
    expect(github.calls).toHaveLength(2);
  });

  it('has none when both lists are empty', async () => {
    const github = githubWith({});

    await expect(github.read()).resolves.toMatchObject({ state: 'none', total: 0, failing: [] });
    expect(github.calls).toHaveLength(2);
  });

  it('is whole when the page GitHub linked to turns out empty', async () => {
    const github = githubWith({
      'check-runs': {
        items: runs(100),
        pages: {
          1: { headers: { link: `<${API}${COMMIT}/check-runs?per_page=100&page=2>; rel="next"` } },
        },
      },
    });

    await expect(github.read()).resolves.toMatchObject({ state: 'passing', total: 100 });
    expect(github.pagesOf('check-runs')).toEqual([1, 2]);
  });
});

describe('checks that cannot be read whole', () => {
  it('reads the most it will, ten full pages', async () => {
    const github = githubWith({ 'check-runs': { items: runs(1_000) } });

    await expect(github.read()).resolves.toMatchObject({ state: 'passing', total: 1_000 });
    expect(github.pagesOf('check-runs')).toHaveLength(10);
  });

  it('refuses one check past that, from the first page’s count, without reading on', async () => {
    const github = githubWith({ 'check-runs': { items: runs(1_001) } });

    await expect(github.read()).rejects.toMatchObject({ code: 'GITHUB_009' });
    expect(github.pagesOf('check-runs')).toEqual([1]);
  });

  it('stops at ten pages and refuses when GitHub gives no count and always links to another', async () => {
    const github = githubWith({ 'check-runs': { items: runs(5_000), total: null } });

    await expect(github.read()).rejects.toMatchObject({ code: 'GITHUB_009' });
    expect(github.pagesOf('check-runs')).toHaveLength(10);
  });

  it.each<ListName>(['check-runs', 'status'])(
    'refuses %s that counts more than its pages gave',
    async (name) => {
      const github = githubWith({ [name]: { items: runs(40), total: 41 } });

      await expect(github.read()).rejects.toMatchObject({ code: 'GITHUB_009' });
    },
  );

  // A status reported again moves to the front, so page two starts with the
  // last of page one: the count matches, and the one that moved was never read.
  it('refuses statuses that moved between two pages, though their number matches', async () => {
    const listed = statuses(150).map((item, index) => ({ ...item, id: index + 1 }));
    const github = githubWith({
      status: {
        items: listed,
        pages: { 2: { body: { total_count: 150, statuses: listed.slice(99, 149) } } },
      },
    });

    await expect(github.read()).rejects.toMatchObject({ code: 'GITHUB_009' });
  });

  it.each<ListName>(['check-runs', 'status'])(
    'refuses %s answered without its list, which is not an empty one',
    async (name) => {
      const github = githubWith({ [name]: { items: [], pages: { 1: { body: {} } } } });

      await expect(github.read()).rejects.toMatchObject({ code: 'GITHUB_009' });
    },
  );
});

/** What a reader is given of the above: the checks part, and how long it is kept. */
describe('the checks part of a pull request’s snapshot', () => {
  const PULL: GithubPullRequestDetail = {
    number: 12,
    nodeId: 'PR_12',
    title: 'Store wallet tokens in the Keychain',
    htmlUrl: 'https://github.com/acme/api/pull/12',
    authorLogin: 'ana',
    authorIsBot: false,
    draft: false,
    state: 'open',
    merged: false,
    mergedAt: null,
    headRef: 'keychain',
    headSha: 'abc123',
    baseRef: 'main',
    createdAt: '2026-10-01T00:00:00Z',
    updatedAt: '2026-10-01T00:00:00Z',
    closedAt: null,
    requestedReviewers: [],
    body: '',
    additions: 1,
    deletions: 0,
    changedFiles: 1,
    mergeable: true,
    mergeableState: 'clean',
    fromFork: false,
  };
  const REPOSITORY: WorkspaceRepository = {
    kind: 'installation',
    installationId: 'inst',
    githubRepoId: 7,
    name: 'api',
    fullName: 'acme/api',
    defaultBranch: 'main',
    private: true,
  };

  async function snapshotOver(github: ReturnType<typeof githubWith>) {
    const cache = memoryCacheFake();
    const port = githubPullsFake({
      readChecks: (...args) => github.adapter.readChecks(...args),
      listFiles: async () => listed([]),
      listReviews: async () => listed([]),
    });
    const key = snapshotKey(CREDENTIAL, REPOSITORY, PULL.number, PULL.updatedAt);
    const snapshot = await new PullRequestSnapshotResolver(port, cache).fill(
      CREDENTIAL,
      REPOSITORY,
      PULL.number,
      PULL,
      key,
      30,
    );
    const kept: readonly unknown[] = cache.set.mock.calls[0] ?? [];
    return { snapshot, keptFor: kept[2] };
  }

  it('carries a failure from the second page', async () => {
    const { snapshot, keptFor } = await snapshotOver(
      githubWith({ 'check-runs': { items: [...runs(100), run('e2e', 'failure')] } }),
    );

    expect(snapshot.checks).toMatchObject({ value: { state: 'failing' }, refusal: null });
    expect(keptFor).toBe(30);
  });

  it.each<[string, PageAnswer, string, number]>([
    ['GitHub failing', { status: 502, body: { message: 'Bad gateway' } }, 'failed', 15],
    [
      'no access',
      { status: 403, body: { message: 'Resource not accessible by integration' } },
      'forbidden',
      15,
    ],
    [
      'a rate limit',
      { status: 403, body: { message: 'You have exceeded a secondary rate limit' } },
      'rate_limited',
      300,
    ],
  ])('is refused, not passing, when page two is %s', async (_what, second, refusal, seconds) => {
    const { snapshot, keptFor } = await snapshotOver(
      githubWith({ 'check-runs': { items: runs(101), pages: { 2: second } } }),
    );

    expect(snapshot.checks).toEqual({ value: null, refusal });
    expect(snapshot.files.refusal).toBeNull();
    expect(keptFor).toBe(seconds);
  });

  it('asks for no second page once the first spent the budget, and says to wait', async () => {
    const spent = {
      headers: {
        'x-ratelimit-remaining': '0',
        'x-ratelimit-reset': String(Math.ceil(Date.now() / 1_000) + 600),
      },
    };
    const github = githubWith({ 'check-runs': { items: runs(101), pages: { 1: spent } } });

    const { snapshot } = await snapshotOver(github);

    expect(snapshot.checks).toEqual({ value: null, refusal: 'rate_limited' });
    expect(github.pagesOf('check-runs')).toEqual([1]);
  });

  it('is refused when there are more checks than are read', async () => {
    const { snapshot, keptFor } = await snapshotOver(
      githubWith({ 'check-runs': { items: runs(1_001) } }),
    );

    expect(snapshot.checks).toEqual({ value: null, refusal: 'failed' });
    expect(keptFor).toBe(15);
  });
});
