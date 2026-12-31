import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { type AccessScope, requireTenant, ScopedRepositoryBase } from '@oppenheimer/backend-authz';
import type { OrganizationId } from '@oppenheimer/shared';
import { IsNull, Repository } from 'typeorm';
import { addressOf, installationIdOf } from '../../github/domain/repository-address.policy';
import { PullRequestResource } from '../pull-requests.resource';
import { WatchedRepositoryOrmEntity } from './watched-repository.orm-entity';
import type {
  RepositoryReader,
  RepositoryWatch,
  WatchedRepositoryRepositoryPort,
} from './watched-repository.repository.port';

@Injectable()
export class WatchedRepositoryRepository
  extends ScopedRepositoryBase<WatchedRepositoryOrmEntity>
  implements WatchedRepositoryRepositoryPort
{
  protected readonly resource = PullRequestResource;
  protected readonly alias = 'watch';

  constructor(
    @InjectRepository(WatchedRepositoryOrmEntity)
    protected readonly repository: Repository<WatchedRepositoryOrmEntity>,
  ) {
    super();
  }

  async findOwn(scope: AccessScope): Promise<RepositoryWatch[]> {
    // The workspace clause is the scope's; the person is this repository's.
    const rows = await this.scopedQuery(scope)
      .andWhere('watch.userId = :userId', { userId: scope.userId })
      .getMany();
    return rows.map((row) => addressOf(row.installationId, Number(row.githubRepoId)));
  }

  async watch(scope: AccessScope, watch: RepositoryWatch): Promise<void> {
    await this.repository
      .createQueryBuilder()
      .insert()
      .values(this.rowOf(scope, watch))
      .orIgnore()
      .execute();
  }

  async unwatch(scope: AccessScope, watch: RepositoryWatch): Promise<void> {
    // `= NULL` matches nothing: a token repository's watch is found with `IS NULL`.
    await this.repository.delete({
      ...this.rowOf(scope, watch),
      installationId: installationIdOf(watch) ?? IsNull(),
    });
  }

  async readerForSystem(
    organizationId: OrganizationId,
    githubRepoId: number,
  ): Promise<RepositoryReader | null> {
    const row = await this.unscopedQuery('the sync names the workspace it reads for')
      .where('watch.organizationId = :organizationId AND watch.githubRepoId = :githubRepoId', {
        organizationId,
        githubRepoId: String(githubRepoId),
      })
      .orderBy('watch.installationId IS NULL', 'ASC')
      .addOrderBy('watch.createdAt', 'ASC')
      .getOne();
    return row
      ? { userId: row.userId, address: addressOf(row.installationId, Number(row.githubRepoId)) }
      : null;
  }

  private rowOf(scope: AccessScope, watch: RepositoryWatch) {
    requireTenant(scope);
    return {
      organizationId: scope.organizationId,
      userId: scope.userId,
      installationId: installationIdOf(watch),
      githubRepoId: String(watch.githubRepoId),
    };
  }
}
