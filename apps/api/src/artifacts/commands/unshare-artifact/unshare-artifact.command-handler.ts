import { Inject } from '@nestjs/common';
import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { requireOrganization } from '@oppenheimer/backend-authz';
import { AppError } from '@oppenheimer/backend-core';
import { ARTIFACT_REPOSITORY } from '../../artifacts.di-tokens';
import type { ArtifactRepositoryPort } from '../../database/artifact.repository.port';
import { ArtifactsErrors } from '../../domain/artifacts.errors';
import { UnshareArtifactCommand } from './unshare-artifact.command';

/**
 * Closes an artifact's public link: its address opens nothing from now on.
 * Idempotent: a page that is not shared is already as asked.
 */
@CommandHandler(UnshareArtifactCommand)
export class UnshareArtifactCommandHandler
  implements ICommandHandler<UnshareArtifactCommand, void>
{
  constructor(@Inject(ARTIFACT_REPOSITORY) private readonly artifacts: ArtifactRepositoryPort) {}

  async execute({ organizationId, artifactId, botId }: UnshareArtifactCommand): Promise<void> {
    requireOrganization(organizationId);
    const notFound = new AppError(ArtifactsErrors.ARTIFACT_NOT_FOUND, {
      detail: `No artifact ${artifactId}`,
    });
    const found = await this.artifacts.findOne(organizationId, artifactId);
    if (found.isNone()) throw notFound;
    const artifact = found.unwrap();
    if (botId !== null && !artifact.isPublishedBy(botId)) throw notFound;
    if (artifact.shareSlug === null) return;
    artifact.unshare();
    if (!(await this.artifacts.saveUnshare(artifact))) throw notFound;
  }
}
