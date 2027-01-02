import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { type AccessScope, requireTenant, ScopedRepositoryBase } from '@oppenheimer/backend-authz';
import {
  type KeysetCursor,
  type KeysetOrder,
  type KeysetPage,
  keysetAfter,
  keysetPage,
} from '@oppenheimer/backend-ddd';
import { Repository } from 'typeorm';
import { PullRequestResource } from '../pull-requests.resource';
import { ReviewSessionOrmEntity } from './review-session.orm-entity';
import type {
  ReviewSessionLink,
  ReviewSessionRepositoryPort,
  ReviewSessionStart,
} from './review-session.repository.port';

/** Newest first, the session's id breaking a tie: a batch resumes after the last one read. */
const NEWEST_FIRST: KeysetOrder = {
  key: '"review"."createdAt"',
  keyType: 'timestamptz',
  id: '"review"."sessionId"',
  idType: 'uuid',
  direction: 'DESC',
};

@Injectable()
export class ReviewSessionRepository
  extends ScopedRepositoryBase<ReviewSessionOrmEntity>
  implements ReviewSessionRepositoryPort
{
  protected readonly resource = PullRequestResource;
  protected readonly alias = 'review';

  constructor(
    @InjectRepository(ReviewSessionOrmEntity)
    protected readonly repository: Repository<ReviewSessionOrmEntity>,
  ) {
    super();
  }

  async link(scope: AccessScope, link: ReviewSessionLink): Promise<void> {
    requireTenant(scope);
    await this.repository
      .createQueryBuilder()
      .insert()
      .values({
        sessionId: link.sessionId,
        organizationId: scope.organizationId,
        userId: scope.userId,
        installationId: link.installationId,
        githubRepoId: String(link.githubRepoId),
        number: link.number,
        repository: link.repository,
        title: link.title,
        headRef: link.headRef,
      })
      .orIgnore()
      .execute();
  }

  async startedIn(
    scope: AccessScope,
    window: { from: Date; to: Date; githubRepoIds: readonly string[] },
    { limit, after }: { limit: number; after: KeysetCursor | null },
  ): Promise<KeysetPage<ReviewSessionStart>> {
    if (window.githubRepoIds.length === 0) return { items: [], next: null };
    const query = this.scopedQuery(scope)
      .andWhere('review.userId = :userId', { userId: scope.userId })
      .andWhere('review.createdAt >= :from AND review.createdAt <= :to', {
        from: window.from,
        to: window.to,
      })
      .andWhere('review.githubRepoId IN (:...githubRepoIds)', {
        githubRepoIds: [...window.githubRepoIds],
      })
      .addSelect(`(${NEWEST_FIRST.key})::text`, 'sortKey')
      .orderBy(NEWEST_FIRST.key, 'DESC')
      .addOrderBy(NEWEST_FIRST.id, 'DESC')
      // One more than asked for, so "is there another batch" needs no count.
      .limit(limit + 1);
    if (after) {
      const predicate = keysetAfter(NEWEST_FIRST, after);
      query.andWhere(predicate.sql, predicate.params);
    }
    const { entities, raw } = await query.getRawAndEntities<{ sortKey: string }>();
    const page = keysetPage(
      entities.map((row, index) => ({ row, sortKey: String(raw[index]?.sortKey) })),
      limit,
      ({ row, sortKey }) => ({ key: sortKey, id: row.sessionId }),
    );
    return {
      items: page.items.map(({ row }) => ({
        sessionId: row.sessionId,
        installationId: row.installationId,
        githubRepoId: Number(row.githubRepoId),
        number: row.number,
        repository: row.repository,
        title: row.title,
        headRef: row.headRef,
        createdAt: row.createdAt,
      })),
      next: page.next,
    };
  }
}
