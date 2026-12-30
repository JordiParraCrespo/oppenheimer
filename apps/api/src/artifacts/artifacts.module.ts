import { Module } from '@nestjs/common';
import { CqrsModule } from '@nestjs/cqrs';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ARTIFACT_COUNT_READER, ARTIFACT_REPOSITORY } from './artifacts.di-tokens';
import { DeleteArtifactCommandHandler } from './commands/delete-artifact/delete-artifact.command-handler';
import { DeleteArtifactHttpController } from './commands/delete-artifact/delete-artifact.http.controller';
import { PublishArtifactCommandHandler } from './commands/publish-artifact/publish-artifact.command-handler';
import { ShareArtifactCommandHandler } from './commands/share-artifact/share-artifact.command-handler';
import { ShareArtifactHttpController } from './commands/share-artifact/share-artifact.http.controller';
import { UnshareArtifactCommandHandler } from './commands/unshare-artifact/unshare-artifact.command-handler';
import { UnshareArtifactHttpController } from './commands/unshare-artifact/unshare-artifact.http.controller';
import { ArtifactMapper } from './database/artifact.mapper';
import { ArtifactOrmEntity } from './database/artifact.orm-entity';
import { ArtifactRepository } from './database/artifact.repository';
import { ArtifactResponseMapper } from './dtos/artifact-response.mapper';
import { FindArtifactHttpController } from './queries/find-artifact/find-artifact.http.controller';
import { FindArtifactQueryHandler } from './queries/find-artifact/find-artifact.query-handler';
import { FindArtifactsHttpController } from './queries/find-artifacts/find-artifacts.http.controller';
import { FindArtifactsQueryHandler } from './queries/find-artifacts/find-artifacts.query-handler';
import { FindSharedArtifactHttpController } from './queries/find-shared-artifact/find-shared-artifact.http.controller';
import { FindSharedArtifactQueryHandler } from './queries/find-shared-artifact/find-shared-artifact.query-handler';

/**
 * Artifacts: pages a bot built and kept in its workspace. Bots publish and
 * revise them through `PublishArtifactCommand` (the `publish_artifact` tool);
 * the person lists, reads, shares and deletes them. A shared page is read by
 * anyone with its public address (`/v1/shared-artifacts/lookup`). The API hands the page out as a
 * JSON string only: what runs it is the console's sandboxed visuals frame.
 */
@Module({
  imports: [CqrsModule, TypeOrmModule.forFeature([ArtifactOrmEntity])],
  controllers: [
    FindArtifactsHttpController,
    FindArtifactHttpController,
    ShareArtifactHttpController,
    UnshareArtifactHttpController,
    DeleteArtifactHttpController,
    FindSharedArtifactHttpController,
  ],
  providers: [
    PublishArtifactCommandHandler,
    DeleteArtifactCommandHandler,
    ShareArtifactCommandHandler,
    UnshareArtifactCommandHandler,
    FindSharedArtifactQueryHandler,
    FindArtifactsQueryHandler,
    FindArtifactQueryHandler,
    ArtifactMapper,
    ArtifactResponseMapper,
    { provide: ARTIFACT_REPOSITORY, useClass: ArtifactRepository },
    { provide: ARTIFACT_COUNT_READER, useExisting: ARTIFACT_REPOSITORY },
  ],
  exports: [ARTIFACT_COUNT_READER],
})
export class ArtifactsModule {}
