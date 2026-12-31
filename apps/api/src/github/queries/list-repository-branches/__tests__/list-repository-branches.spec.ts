import type { AccessScope } from '@oppenheimer/backend-authz';
import { RedisCacheService } from '@oppenheimer/backend-cache';
import { None, Some } from 'oxide.ts';
import { describe, expect, it, vi } from 'vitest';
import { testId } from '../../../../__tests__/ids.spec-support';
import { redisFake } from '../../../../__tests__/store-fakes.spec-support';
import {
  githubAppFake,
  githubInstallationRepositoryFake,
} from '../../../__tests__/github-ports.spec-support';
import type { GithubInstallationRepositoryPort } from '../../../database/github-installation.repository.port';
import { GithubInstallationEntity } from '../../../domain/github-installation.entity';
import type { GithubAppPort, GithubBranchListing } from '../../../infrastructure/github-app.port';
import { ListRepositoryBranchesQuery } from '../list-repository-branches.query';
import { ListRepositoryBranchesQueryHandler } from '../list-repository-branches.query-handler';

/**
 * A picker opening reads the branches live (the one just pushed is the one
 * wanted); the search typed after it, and a later page, reuse that read, so
 * typing does not spend the installation's GitHub budget a keystroke at a time.
 *
 * The refresh guarantee, on any number of replicas sharing one Redis: a picker
 * opening answers a GitHub read that started after it arrived, and a search
 * after it never answers a read older than that one.
 */

const LISTING: GithubBranchListing = {
  defaultBranch: 'main',
  stoppedShort: false,
  items: [{ name: 'main', commitSha: 'abc', protected: true }],
};
/** What GitHub answered before `feature/old` was deleted. */
const BEFORE_DELETE: GithubBranchListing = {
  defaultBranch: 'main',
  stoppedShort: false,
  items: [
    { name: 'main', commitSha: 'abc', protected: true },
    { name: 'feature/old', commitSha: 'def', protected: false },
  ],
};
/** What GitHub answers after. */
const AFTER_DELETE: GithubBranchListing = LISTING;

const scope: AccessScope = {
  userId: testId('ana'),
  organizationId: testId('org-acme'),
  teamIds: [],
  grants: new Map(),
  bypass: false,
};

const installation = GithubInstallationEntity.connect(
  {
    organizationId: testId('org-acme'),
    githubInstallationId: 45678901,
    accountLogin: 'acme-labs',
    accountType: 'Organization',
    repositorySelection: 'selected',
    installedByUserId: testId('ana'),
    suspendedAt: null,
  },
  new Date('2026-09-01T09:00:00Z'),
);

/** A promise the test resolves when it chooses: the barrier a GitHub read waits on. */
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

/** One Redis every replica shares: GET, SET (with EX and NX) and the cache's load over a map. */
function sharedRedis() {
  const store = new Map<string, string>();
  return {
    store,
    get: vi.fn(async (key: string) => store.get(key) ?? null),
    set: vi.fn(async (key: string, value: string, ...options: unknown[]) => {
      if (options.includes('NX') && store.has(key)) return null;
      store.set(key, value);
      return 'OK';
    }),
    mget: vi.fn(async (...keys: string[]) => keys.map((key) => store.get(key) ?? null)),
    /** The store of a loaded value, unless the key's invalidation stamp moved since the read. */
    eval: vi.fn(
      async (_script: string, _keys: number, key: string, stampKey: string, ...args: unknown[]) => {
        const [value, , stamp] = args;
        if ((store.get(stampKey) ?? '') !== stamp) return 0;
        store.set(key, value as string);
        return 1;
      },
    ),
  };
}

/** A Redis that is down: every command fails. */
function downRedis() {
  const fail = vi.fn(async () => {
    throw new Error('connect ECONNREFUSED');
  });
  return { get: fail, mget: fail, set: fail, eval: fail };
}

/** GitHub, shared by every replica; `listRepositoryBranches` is set per test. */
function fakeGithub() {
  return {
    listRepositoryBranches: vi.fn<GithubAppPort['listRepositoryBranches']>(),
  };
}

/** One API replica: its own handler and its own in-process single-flight, over the given Redis. */
function replica(redis: object, github: ReturnType<typeof fakeGithub>) {
  const installations = {
    findOneById: vi.fn(async (_scope: AccessScope, id: string) =>
      id === installation.id ? Some(installation) : None,
    ),
  } satisfies Pick<GithubInstallationRepositoryPort, 'findOneById'>;
  return new ListRepositoryBranchesQueryHandler(
    githubInstallationRepositoryFake(installations),
    githubAppFake(github),
    new RedisCacheService(redisFake(redis)),
  );
}

const opening = () =>
  new ListRepositoryBranchesQuery({
    scope,
    installationId: installation.id,
    githubRepoId: 42,
    fresh: true,
  });
const search = () =>
  new ListRepositoryBranchesQuery({
    scope,
    installationId: installation.id,
    githubRepoId: 42,
    fresh: false,
  });

/** Lets every pending promise callback run, so a request reaches its next await. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

/** GitHub held: the first read answers `BEFORE_DELETE` when the test releases it; every later read answers `AFTER_DELETE`. */
function slowFirstRead(github: ReturnType<typeof fakeGithub>) {
  const firstRead = deferred<GithubBranchListing>();
  github.listRepositoryBranches
    .mockImplementationOnce(() => firstRead.promise)
    .mockResolvedValue(AFTER_DELETE);
  return firstRead;
}

describe('list repository branches', () => {
  it('reuses the opening read for the search typed after it', async () => {
    const github = fakeGithub();
    github.listRepositoryBranches.mockResolvedValue(LISTING);
    const handler = replica(sharedRedis(), github);

    expect(await handler.execute(opening())).toEqual(LISTING);
    expect(await handler.execute(search())).toEqual(LISTING);
    expect(await handler.execute(search())).toEqual(LISTING);

    expect(github.listRepositoryBranches).toHaveBeenCalledTimes(1);
    expect(github.listRepositoryBranches).toHaveBeenCalledWith(45678901, 42);
  });

  it('shares one read between the searches that arrive while it runs', async () => {
    const github = fakeGithub();
    const read = deferred<GithubBranchListing>();
    github.listRepositoryBranches.mockImplementation(() => read.promise);
    const handler = replica(sharedRedis(), github);

    const searches = [handler.execute(search()), handler.execute(search())];
    await settle();
    read.resolve(LISTING);

    expect(await Promise.all(searches)).toEqual([LISTING, LISTING]);
    expect(github.listRepositoryBranches).toHaveBeenCalledTimes(1);
  });

  it('reads GitHub again each time the picker opens', async () => {
    const github = fakeGithub();
    github.listRepositoryBranches.mockResolvedValue(LISTING);
    const handler = replica(sharedRedis(), github);

    await handler.execute(opening());
    await handler.execute(opening());

    expect(github.listRepositoryBranches).toHaveBeenCalledTimes(2);
  });

  it('does not join a read that started before the picker opened, on the same replica', async () => {
    const github = fakeGithub();
    const firstRead = slowFirstRead(github);
    const handler = replica(sharedRedis(), github);

    // A search is reading GitHub, slowly, when the branch is deleted.
    const staleSearch = handler.execute(search());
    await settle();
    expect(github.listRepositoryBranches).toHaveBeenCalledTimes(1);

    // The picker opens after the deletion, while that read is still running.
    const reopened = handler.execute(opening());
    await settle();
    firstRead.resolve(BEFORE_DELETE);

    expect(await reopened).toEqual(AFTER_DELETE);
    expect(await staleSearch).toEqual(BEFORE_DELETE);
    expect(await handler.execute(search())).toEqual(AFTER_DELETE);
  });

  it('keeps a slow read on another replica from writing over the picker’s fresh read', async () => {
    const redis = sharedRedis();
    const github = fakeGithub();
    const firstRead = slowFirstRead(github);
    const a = replica(redis, github);
    const b = replica(redis, github);

    // Replica A is reading GitHub, slowly, when the branch is deleted.
    const staleSearch = a.execute(search());
    await settle();

    // Replica B serves the picker opening after the deletion, and answers.
    expect(await b.execute(opening())).toEqual(AFTER_DELETE);

    // Then A's read lands, with the listing from before the deletion.
    firstRead.resolve(BEFORE_DELETE);
    expect(await staleSearch).toEqual(BEFORE_DELETE);

    // The search typed next, on either replica, reuses B's read, not A's.
    expect(await a.execute(search())).toEqual(AFTER_DELETE);
    expect(await b.execute(search())).toEqual(AFTER_DELETE);
    expect(github.listRepositoryBranches).toHaveBeenCalledTimes(2);
  });

  it('answers from GitHub when Redis is down', async () => {
    const github = fakeGithub();
    github.listRepositoryBranches.mockResolvedValue(LISTING);
    const handler = replica(downRedis(), github);

    expect(await handler.execute(opening())).toEqual(LISTING);
    expect(await handler.execute(search())).toEqual(LISTING);
  });
});
