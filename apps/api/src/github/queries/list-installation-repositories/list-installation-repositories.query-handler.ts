import { Inject } from '@nestjs/common';
import { type IQueryHandler, QueryHandler } from '@nestjs/cqrs';
import { CacheService } from '@oppenheimer/backend-cache';
import {
  GithubInstallationNotFoundError,
  GithubInstallationSuspendedError,
} from '../../application/github-errors.factory';
import {
  installationRepositoriesKey,
  REPOSITORIES_TTL_SECONDS,
} from '../../application/repositories/repository-cache.policy';
import type { GithubInstallationRepositoryPort } from '../../database/github-installation.repository.port';
import { GITHUB_APP, GITHUB_INSTALLATION_REPOSITORY } from '../../github.di-tokens';
import type {
  GithubAppPort,
  GithubListRead,
  GithubRepository,
} from '../../infrastructure/github-app.port';
import { ListInstallationRepositoriesQuery } from './list-installation-repositories.query';

/**
 * The picker's page, from the listing the repository reads share
 * (`installationRepositoriesKey`): a one-minute cache of GitHub's answer, not a
 * mirror anything authorises against.
 */
@QueryHandler(ListInstallationRepositoriesQuery)
export class ListInstallationRepositoriesQueryHandler
  implements IQueryHandler<ListInstallationRepositoriesQuery, GithubListRead<GithubRepository>>
{
  constructor(
    @Inject(GITHUB_INSTALLATION_REPOSITORY)
    private readonly installations: GithubInstallationRepositoryPort,
    @Inject(GITHUB_APP)
    private readonly github: GithubAppPort,
    private readonly cache: CacheService,
  ) {}

  async execute(
    query: ListInstallationRepositoriesQuery,
  ): Promise<GithubListRead<GithubRepository>> {
    const found = await this.installations.findOneById(query.scope, query.installationId);
    if (found.isNone()) {
      throw new GithubInstallationNotFoundError({
        detail: `No GitHub installation with id ${query.installationId}`,
      });
    }

    const installation = found.unwrap();
    if (!installation.isUsable) {
      throw new GithubInstallationSuspendedError({
        detail: `Installation ${installation.accountLogin} is suspended or no longer installed`,
      });
    }

    // Single-flight: when the entry expires under a picker's keystrokes, the
    // requests in flight share one GitHub listing instead of each paginating
    // the whole installation.
    return this.cache.getOrSet(
      installationRepositoriesKey(installation.id),
      REPOSITORIES_TTL_SECONDS,
      () => this.github.listInstallationRepositories(installation.githubInstallationId),
    );
  }
}
