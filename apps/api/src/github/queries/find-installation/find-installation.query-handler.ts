import { Inject } from '@nestjs/common';
import { type IQueryHandler, QueryHandler } from '@nestjs/cqrs';
import { GithubInstallationNotFoundError } from '../../application/github-errors.factory';
import type { GithubInstallationRepositoryPort } from '../../database/github-installation.repository.port';
import type { GithubInstallationEntity } from '../../domain/github-installation.entity';
import { GITHUB_INSTALLATION_REPOSITORY } from '../../github.di-tokens';
import { FindInstallationQuery } from './find-installation.query';

@QueryHandler(FindInstallationQuery)
export class FindInstallationQueryHandler
  implements IQueryHandler<FindInstallationQuery, GithubInstallationEntity>
{
  constructor(
    @Inject(GITHUB_INSTALLATION_REPOSITORY)
    private readonly installations: GithubInstallationRepositoryPort,
  ) {}

  async execute(query: FindInstallationQuery): Promise<GithubInstallationEntity> {
    const found = await this.installations.findOneById(query.scope, query.installationId);

    if (found.isNone()) {
      throw new GithubInstallationNotFoundError({
        detail: `No GitHub installation with id ${query.installationId}`,
      });
    }

    return found.unwrap();
  }
}
