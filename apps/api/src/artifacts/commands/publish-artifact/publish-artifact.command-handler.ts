import { Inject } from '@nestjs/common';
import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { AppError } from '@oppenheimer/backend-core';
import { ARTIFACTS_PER_WORKSPACE_MAX } from '@oppenheimer/shared';
import { ARTIFACT_REPOSITORY } from '../../artifacts.di-tokens';
import type { ArtifactRepositoryPort } from '../../database/artifact.repository.port';
import { ArtifactEntity } from '../../domain/artifact.entity';
import { ArtifactsErrors } from '../../domain/artifacts.errors';
import { PublishArtifactCommand, type PublishedArtifact } from './publish-artifact.command';

/**
 * A new artifact takes a place in the workspace, up to
 * `ARTIFACTS_PER_WORKSPACE_MAX`; a revision takes none, and reaches only an
 * artifact this bot published, so one bot never rewrites another's page.
 * Another bot's artifact, and another workspace's, are not found. A revision
 * closes the page's public link, if it had one: sharing it again is the
 * person's to approve.
 */
@CommandHandler(PublishArtifactCommand)
export class PublishArtifactCommandHandler
  implements ICommandHandler<PublishArtifactCommand, PublishedArtifact>
{
  constructor(@Inject(ARTIFACT_REPOSITORY) private readonly artifacts: ArtifactRepositoryPort) {}

  async execute(command: PublishArtifactCommand): Promise<PublishedArtifact> {
    const page = { title: command.title, format: command.format, content: command.content };
    if (command.artifactId === null) {
      const artifact = ArtifactEntity.publish(command.organizationId, command.botId, page);
      if (!(await this.artifacts.insertWithin(artifact, ARTIFACTS_PER_WORKSPACE_MAX))) {
        throw new AppError(ArtifactsErrors.TOO_MANY_ARTIFACTS, {
          detail: `The workspace keeps ${ARTIFACTS_PER_WORKSPACE_MAX} artifacts`,
        });
      }
      return { artifactId: artifact.id, revised: false, unshared: false };
    }
    const found = await this.artifacts.findOne(command.organizationId, command.artifactId);
    const notFound = new AppError(ArtifactsErrors.ARTIFACT_NOT_FOUND, {
      detail: `No artifact ${command.artifactId} of this bot`,
    });
    if (found.isNone() || !found.unwrap().isPublishedBy(command.botId)) throw notFound;
    const artifact = found.unwrap();
    const unshared = artifact.revise(page);
    if (!(await this.artifacts.revise(artifact, command.botId))) throw notFound;
    return { artifactId: artifact.id, revised: true, unshared };
  }
}
