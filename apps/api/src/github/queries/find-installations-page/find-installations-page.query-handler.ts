import { Inject } from '@nestjs/common';
import { type IQueryHandler, QueryHandler } from '@nestjs/cqrs';
import { type ListPage, listPageRequestOf } from '../../../config/list-page';
import { installationCursor } from '../../application/github-list-cursor.policy';
import type { GithubInstallationRepositoryPort } from '../../database/github-installation.repository.port';
import type { GithubInstallationEntity } from '../../domain/github-installation.entity';
import { GITHUB_INSTALLATION_REPOSITORY } from '../../github.di-tokens';
import { FindInstallationsPageQuery } from './find-installations-page.query';

/** One page of the workspace’s live GitHub installations. */
@QueryHandler(FindInstallationsPageQuery)
export class FindInstallationsPageQueryHandler
  implements IQueryHandler<FindInstallationsPageQuery, ListPage<GithubInstallationEntity>>
{
  constructor(
    @Inject(GITHUB_INSTALLATION_REPOSITORY)
    private readonly installations: GithubInstallationRepositoryPort,
  ) {}

  async execute({
    scope,
    page,
  }: FindInstallationsPageQuery): Promise<ListPage<GithubInstallationEntity>> {
    return this.installations.findPage(scope, listPageRequestOf(page, installationCursor));
  }
}
