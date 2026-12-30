import { Inject } from '@nestjs/common';
import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { requireOrganization } from '@oppenheimer/backend-authz';
import { ArtifactArtifactNotFoundError } from '../../application/artifact-errors.factory';
import { ARTIFACT_REPOSITORY } from '../../artifacts.di-tokens';
import type { ArtifactRepositoryPort } from '../../database/artifact.repository.port';
import { DeleteArtifactCommand } from './delete-artifact.command';

/** The person removes an artifact of their workspace; another workspace's is not found. */
@CommandHandler(DeleteArtifactCommand)
export class DeleteArtifactCommandHandler implements ICommandHandler<DeleteArtifactCommand, void> {
  constructor(@Inject(ARTIFACT_REPOSITORY) private readonly artifacts: ArtifactRepositoryPort) {}

  async execute({ organizationId, artifactId }: DeleteArtifactCommand): Promise<void> {
    requireOrganization(organizationId);
    const notFound = new ArtifactArtifactNotFoundError({
      detail: `No artifact ${artifactId}`,
    });
    const found = await this.artifacts.findOne(organizationId, artifactId);
    if (found.isNone()) throw notFound;
    const artifact = found.unwrap();
    artifact.remove();
    if (!(await this.artifacts.delete(artifact))) throw notFound;
  }
}
