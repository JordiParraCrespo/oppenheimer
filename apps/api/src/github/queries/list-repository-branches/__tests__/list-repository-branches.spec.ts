import type { AccessScope } from '@oppenheimer/backend-authz';
import { type CacheService, RedisCacheService } from '@oppenheimer/backend-cache';
import type Redis from 'ioredis';
import { None, Some } from 'oxide.ts';
import { describe, expect, it, vi } from 'vitest';
import type { GithubInstallationRepositoryPort } from '../../../database/github-installation.repository.port';
import { GithubInstallationEntity } from '../../../domain/github-installation.entity';
import type { GithubAppPort } from '../../../infrastructure/github-app.port';
import { ListRepositoryBranchesQuery } from '../list-repository-branches.query';
import { ListRepositoryBranchesQueryHandler } from '../list-repository-branches.query-handler';

/**
 * A picker opening reads the branches live (the one just pushed is the one
 * wanted); the search typed after it, and a later page, reuse that read, so
 * typing does not spend the installation's GitHub budget a keystroke at a time.
 */

const LISTING = {
  defaultBranch: 'main',
  branches: [{ name: 'main', commitSha: 'abc', protected: true }],
};

const scope: AccessScope = {
  userId: 'ana',
  organizationId: 'org-acme',
  teamIds: [],
  grants: new Map(),
  bypass: false,
};

function build() {
  const installation = GithubInstallationEntity.connect({
    organizationId: 'org-acme',
    githubInstallationId: 45678901,
    accountLogin: 'acme-labs',
    accountType: 'Organization',
    repositorySelection: 'selected',
    installedByUserId: 'ana',
    suspendedAt: null,
  });
  const installations = {
    findOneById: vi.fn(async (_scope: AccessScope, id: string) =>
      id === installation.id ? Some(installation) : None,
    ),
  } satisfies Pick<GithubInstallationRepositoryPort, 'findOneById'>;
  const github = {
    listRepositoryBranches: vi.fn().mockResolvedValue(LISTING),
  } satisfies Pick<GithubAppPort, 'listRepositoryBranches'>;
  const store = new Map<string, string>();
  const redis = {
    get: vi.fn(async (key: string) => store.get(key) ?? null),
    set: vi.fn(async (key: string, value: string) => {
      store.set(key, value);
      return 'OK';
    }),
    del: vi.fn(async (key: string) => (store.delete(key) ? 1 : 0)),
  };
  const handler = new ListRepositoryBranchesQueryHandler(
    installations as unknown as GithubInstallationRepositoryPort,
    github as unknown as GithubAppPort,
    new RedisCacheService(redis as unknown as Redis) as unknown as CacheService,
  );
  const query = (fresh: boolean) =>
    new ListRepositoryBranchesQuery({
      scope,
      installationId: installation.id,
      githubRepoId: 42,
      fresh,
    });
  return { handler, github, query };
}

describe('list repository branches', () => {
  it('reuses the opening read for the search typed after it', async () => {
    const subject = build();

    expect(await subject.handler.execute(subject.query(true))).toEqual(LISTING);
    expect(await subject.handler.execute(subject.query(false))).toEqual(LISTING);
    expect(await subject.handler.execute(subject.query(false))).toEqual(LISTING);

    expect(subject.github.listRepositoryBranches).toHaveBeenCalledTimes(1);
    expect(subject.github.listRepositoryBranches).toHaveBeenCalledWith(45678901, 42);
  });

  it('reads GitHub again each time the picker opens', async () => {
    const subject = build();

    await subject.handler.execute(subject.query(true));
    await subject.handler.execute(subject.query(true));

    expect(subject.github.listRepositoryBranches).toHaveBeenCalledTimes(2);
  });
});
