import { Inject } from '@nestjs/common';
import { type IQueryHandler, QueryHandler } from '@nestjs/cqrs';
import { requireOrganization } from '@oppenheimer/backend-authz';
import { requireFound } from '@oppenheimer/backend-core';
import { ArtifactArtifactNotFoundError } from '../../application/artifact-errors.factory';
import { ARTIFACT_REPOSITORY } from '../../artifacts.di-tokens';
import type { ArtifactRepositoryPort } from '../../database/artifact.repository.port';
import type { ArtifactEntity } from '../../domain/artifact.entity';
import { FindArtifactQuery } from './find-artifact.query';

/** One artifact of the caller's workspace, with its page; another workspace's is not found. */
@QueryHandler(FindArtifactQuery)
export class FindArtifactQueryHandler implements IQueryHandler<FindArtifactQuery, ArtifactEntity> {
  constructor(@Inject(ARTIFACT_REPOSITORY) private readonly artifacts: ArtifactRepositoryPort) {}

  async execute({ organizationId, artifactId }: FindArtifactQuery): Promise<ArtifactEntity> {
    requireOrganization(organizationId);
    return requireFound(
      await this.artifacts.findOne(organizationId, artifactId),
      ArtifactArtifactNotFoundError,
      { detail: `No artifact ${artifactId}` },
    );
  }
}
