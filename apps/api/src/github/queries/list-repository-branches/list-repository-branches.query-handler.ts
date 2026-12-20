import { Inject } from '@nestjs/common';
import { type IQueryHandler, QueryHandler } from '@nestjs/cqrs';
import { CacheService } from '@oppenheimer/backend-cache';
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

    const key = `github:branches:${installation.id}:${query.githubRepoId}`;
    if (query.fresh) await this.cache.del(key);
    return this.cache.getOrSet(key, CACHE_TTL_SECONDS, () =>
      this.github.listRepositoryBranches(installation.githubInstallationId, query.githubRepoId),
    );
  }
}
