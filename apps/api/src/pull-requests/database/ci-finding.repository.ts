import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { type AccessScope, ScopedRepositoryBase } from '@oppenheimer/backend-authz';
import { Repository } from 'typeorm';
import { CiFindingMapper } from '../ci-finding.mapper';
import type { CiFindingEntity } from '../domain/ci-finding.entity';
import type { CiDiagnosisTally } from '../domain/pull-request-analytics.policy';
import { PullRequestResource } from '../pull-requests.resource';
import { CiFindingOrmEntity } from './ci-finding.orm-entity';
import type {
  CiFindingHead,
  CiFindingRepositoryPort,
  CiFindingWindow,
} from './ci-finding.repository.port';

/** The columns a second look at a check replaces; who and where stay the first row's key. */
const REPLACED: (keyof CiFindingOrmEntity)[] = [
  'rootCause',
  'relation',
  'flake',
  'action',
  'next',
  'confidence',
  'evidence',
  'recordedByUserId',
  'recordedByBotId',
  'updatedAt',
];

@Injectable()
export class CiFindingRepository
  extends ScopedRepositoryBase<CiFindingOrmEntity>
  implements CiFindingRepositoryPort
{
  protected readonly resource = PullRequestResource;
  protected readonly alias = 'finding';

  constructor(
    @InjectRepository(CiFindingOrmEntity)
    protected readonly repository: Repository<CiFindingOrmEntity>,
    private readonly mapper: CiFindingMapper,
  ) {
    super();
  }

  async record(findings: readonly CiFindingEntity[]): Promise<void> {
    if (findings.length === 0) return;
    await this.repository
      .createQueryBuilder()
      .insert()
      .values(findings.map((finding) => this.mapper.toPersistence(finding)))
      .orUpdate(REPLACED, ['organizationId', 'githubRepoId', 'number', 'headSha', 'check'])
      .updateEntity(false)
      .execute();
  }

  async findForHead(scope: AccessScope, head: CiFindingHead): Promise<CiFindingEntity[]> {
    const rows = await this.scopedQuery(scope)
      .andWhere(
        'finding.githubRepoId = :githubRepoId AND finding.number = :number AND finding.headSha = :headSha',
        { githubRepoId: String(head.githubRepoId), number: head.number, headSha: head.headSha },
      )
      .orderBy('finding.check', 'ASC')
      .getMany();
    return rows.map((row) => this.mapper.toDomain(row));
  }

  async tallyIn(scope: AccessScope, window: CiFindingWindow): Promise<CiDiagnosisTally[]> {
    if (window.githubRepoIds.length === 0) return [];
    const rows = await this.inWindow(scope, window)
      .select('finding.check', 'check')
      .addSelect('finding.flake', 'flake')
      .addSelect('finding.relation', 'relation')
      .addSelect('count(*)::integer', 'count')
      .groupBy('finding.check')
      .addGroupBy('finding.flake')
      .addGroupBy('finding.relation')
      .getRawMany<{ check: string; flake: string; relation: string; count: number | string }>();
    return rows.map((row) => ({
      check: row.check,
      flake: row.flake as CiDiagnosisTally['flake'],
      relation: row.relation as CiDiagnosisTally['relation'],
      count: Number(row.count),
    }));
  }

  async latestIn(
    scope: AccessScope,
    window: CiFindingWindow,
    limit: number,
  ): Promise<CiFindingEntity[]> {
    if (window.githubRepoIds.length === 0) return [];
    const rows = await this.inWindow(scope, window)
      .orderBy('finding.createdAt', 'DESC')
      .addOrderBy('finding.id', 'ASC')
      .take(limit)
      .getMany();
    return rows.map((row) => this.mapper.toDomain(row));
  }

  private inWindow(scope: AccessScope, window: CiFindingWindow) {
    return this.scopedQuery(scope)
      .andWhere('finding.createdAt >= :from AND finding.createdAt <= :to', {
        from: window.from,
        to: window.to,
      })
      .andWhere('finding.githubRepoId IN (:...githubRepoIds)', {
        githubRepoIds: [...window.githubRepoIds],
      });
  }
}
