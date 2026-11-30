import { Inject } from '@nestjs/common';
import { type IQueryHandler, QueryHandler } from '@nestjs/cqrs';
import { requireOrganization } from '@oppenheimer/backend-authz';
import { ARTIFACTS_PER_WORKSPACE_MAX } from '@oppenheimer/shared';
import { ARTIFACT_REPOSITORY } from '../../artifacts.di-tokens';
import type { ArtifactRepositoryPort } from '../../database/artifact.repository.port';
import type { ArtifactSummary } from '../../domain/artifact.entity';
import { FindArtifactsQuery } from './find-artifacts.query';

/** The workspace's artifacts, last changed first: all of them, since a workspace keeps at most the cap. */
@QueryHandler(FindArtifactsQuery)
export class FindArtifactsQueryHandler
  implements IQueryHandler<FindArtifactsQuery, ArtifactSummary[]>
{
  constructor(@Inject(ARTIFACT_REPOSITORY) private readonly artifacts: ArtifactRepositoryPort) {}

  async execute({ organizationId }: FindArtifactsQuery): Promise<ArtifactSummary[]> {
    requireOrganization(organizationId);
    return this.artifacts.findSummaries(organizationId, ARTIFACTS_PER_WORKSPACE_MAX);
  }
}
