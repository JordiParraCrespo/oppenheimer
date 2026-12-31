import { Inject } from '@nestjs/common';
import { type IQueryHandler, QueryHandler } from '@nestjs/cqrs';
import { Clock } from '@oppenheimer/backend-core';
import type { PullRequestDirectoryPort } from '../../../github/application/pull-requests/pull-request-directory.port';
import type { PullRequestReadPort } from '../../../github/application/pull-requests/pull-request-read.port';
import { PULL_REQUEST_DIRECTORY, PULL_REQUEST_READS } from '../../../github/github.di-tokens';
import type { CiFindingRepositoryPort } from '../../database/ci-finding.repository.port';
import { CiFindingResponseMapper } from '../../dtos/ci-finding-response.mapper';
import type { PullRequestDetailResponseDto } from '../../dtos/pull-request.response.dto';
import { PullRequestResponseMapper } from '../../dtos/pull-request-response.mapper';
import { CI_FINDING_REPOSITORY } from '../../pull-requests.di-tokens';
import { FindPullRequestQuery } from './find-pull-request.query';

/**
 * One pull request's briefing: GitHub's detail, its lane, what holds it and
 * the path to merge, with what its head's failing checks came to.
 */
@QueryHandler(FindPullRequestQuery)
export class FindPullRequestQueryHandler
  implements IQueryHandler<FindPullRequestQuery, PullRequestDetailResponseDto>
{
  constructor(
    @Inject(PULL_REQUEST_READS)
    private readonly reads: PullRequestReadPort,
    @Inject(PULL_REQUEST_DIRECTORY)
    private readonly directory: PullRequestDirectoryPort,
    private readonly mapper: PullRequestResponseMapper,
    @Inject(CI_FINDING_REPOSITORY) private readonly findings: CiFindingRepositoryPort,
    private readonly findingMapper: CiFindingResponseMapper,
    private readonly clock: Clock,
  ) {}

  async execute({ scope, address }: FindPullRequestQuery): Promise<PullRequestDetailResponseDto> {
    const [snapshot, viewerLogin] = await Promise.all([
      this.reads.pullRequest(scope, address),
      this.directory.viewerLogin(scope),
    ]);
    const findings = await this.findings.findForHead(scope, {
      githubRepoId: address.githubRepoId,
      number: address.number,
      headSha: snapshot.pull.headSha,
    });
    return {
      ...this.mapper.toDetail(snapshot, viewerLogin, this.clock.now().toDate()),
      ciFindings: findings.map((finding) => this.findingMapper.toResponse(finding)),
    };
  }
}
