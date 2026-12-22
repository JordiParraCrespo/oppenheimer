import { randomUUID } from 'node:crypto';
import { Inject } from '@nestjs/common';
import { type IQueryHandler, QueryHandler } from '@nestjs/cqrs';
import { CacheService, cacheKey } from '@oppenheimer/backend-cache';
import { AppError } from '@oppenheimer/backend-core';
import type { GithubInstallationRepositoryPort } from '../../database/github-installation.repository.port';
import { GithubErrors } from '../../domain/github.errors';
import { GITHUB_APP, GITHUB_INSTALLATION_REPOSITORY } from '../../github.di-tokens';
import type { GithubAppPort, GithubBranch } from '../../infrastructure/github-app.port';
import { ListRepositoryBranchesQuery } from './list-repository-branches.query';

/**
 * How long a search or a later page reuses the listing the first page read:
 * a search as typed reads GitHub once, not once a keystroke.
 */
const CACHE_TTL_SECONDS = 60;

/**
 * Coverage is GitHub's answer, not ours. The installation is loaded here under
 * the caller's scope and checked for usability; whether it covers *this*
 * repository is decided by GitHub refusing the repository read, which is what
 * `GITHUB_010` reports. Nothing rebuilds the installation's repository set to
 * ask a question GitHub already answers.
 */
@QueryHandler(ListRepositoryBranchesQuery)
export class ListRepositoryBranchesQueryHandler
  implements
    IQueryHandler<ListRepositoryBranchesQuery, { branches: GithubBranch[]; defaultBranch: string }>
{
  constructor(
    @Inject(GITHUB_INSTALLATION_REPOSITORY)
    private readonly installations: GithubInstallationRepositoryPort,
    @Inject(GITHUB_APP)
    private readonly github: GithubAppPort,
    private readonly cache: CacheService,
  ) {}

  async execute(
    query: ListRepositoryBranchesQuery,
  ): Promise<{ branches: GithubBranch[]; defaultBranch: string }> {
    const found = await this.installations.findOneById(query.scope, query.installationId);
    if (found.isNone()) {
      throw new AppError(GithubErrors.INSTALLATION_NOT_FOUND, {
        detail: `No GitHub installation with id ${query.installationId}`,
      });
    }

    const installation = found.unwrap();
    if (!installation.isUsable) {
      throw new AppError(GithubErrors.INSTALLATION_SUSPENDED, {
        detail: `Installation ${installation.accountLogin} is suspended or no longer installed`,
      });
    }

    const repository = `${installation.id}:${query.githubRepoId}`;
    const generation = await this.generation(repository, query.fresh);
    return this.cache.getOrSet(
      cacheKey<{ branches: GithubBranch[]; defaultBranch: string }>(
        'github:branches',
        repository,
        generation,
      ),
      CACHE_TTL_SECONDS,
      () =>
        this.github.listRepositoryBranches(installation.githubInstallationId, query.githubRepoId),
    );
  }

  /**
   * Which listing this request reads: a token in Redis, shared by every
   * replica, that names the current one.
   *
   * A picker opening writes a new token, so its listing has a key no read
   * that started before it can join (the single-flight is per key) or write
   * (a slow read on any replica lands under the old token, which nobody reads
   * again). A search reads the token and joins the opening's listing. A token
   * is never reused, so one that expires costs a GitHub read and never brings
   * back an old listing; with no token, the first search mints one and the
   * searches beside it take the same. A cache that is down never fails the
   * request: it reads GitHub under a token of its own.
   */
  private async generation(repository: string, fresh: boolean): Promise<string> {
    const key = cacheKey<string>('github:branches-generation', repository);
    const minted = randomUUID();
    try {
      if (fresh) {
        await this.cache.set(key, minted, CACHE_TTL_SECONDS);
        return minted;
      }
      const current = await this.cache.get(key);
      if (current) return current;
      if (await this.cache.setIfAbsent(key, minted, CACHE_TTL_SECONDS)) return minted;
      return (await this.cache.get(key)) ?? minted;
    } catch {
      return minted;
    }
  }
}
