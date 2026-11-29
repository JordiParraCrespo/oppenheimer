import { Inject } from '@nestjs/common';
import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { requireOrganization } from '@oppenheimer/backend-authz';
import { AppError } from '@oppenheimer/backend-core';
import { ARTIFACT_REPOSITORY } from '../../artifacts.di-tokens';
import type { ArtifactRepositoryPort } from '../../database/artifact.repository.port';
import type { ArtifactEntity } from '../../domain/artifact.entity';
import { ArtifactsErrors } from '../../domain/artifacts.errors';
import { ShareArtifactCommand } from './share-artifact.command';

/**
 * Opens an artifact's public link and answers its address. Already shared,
 * it answers the address it has; of two shares at once, the one that loses
 * reads the winner's back, so both callers hand out the one link that works.
 */
@CommandHandler(ShareArtifactCommand)
export class ShareArtifactCommandHandler implements ICommandHandler<ShareArtifactCommand, string> {
  constructor(@Inject(ARTIFACT_REPOSITORY) private readonly artifacts: ArtifactRepositoryPort) {}

  async execute({ organizationId, artifactId, botId }: ShareArtifactCommand): Promise<string> {
    requireOrganization(organizationId);
    const artifact = await this.load(organizationId, artifactId, botId);
    if (artifact.shareSlug !== null) return artifact.shareSlug;
    const minted = artifact.share();
    if (await this.artifacts.saveShare(artifact)) return minted;
    const current = await this.load(organizationId, artifactId, botId);
    if (current.shareSlug === null) throw notFound(artifactId);
    return current.shareSlug;
  }

  private async load(
    organizationId: string,
    artifactId: string,
    botId: string | null,
  ): Promise<ArtifactEntity> {
    const found = await this.artifacts.findOne(organizationId, artifactId);
    if (found.isNone()) throw notFound(artifactId);
    const artifact = found.unwrap();
    if (botId !== null && !artifact.isPublishedBy(botId)) throw notFound(artifactId);
    return artifact;
  }
}

function notFound(artifactId: string): AppError {
  return new AppError(ArtifactsErrors.ARTIFACT_NOT_FOUND, { detail: `No artifact ${artifactId}` });
}
