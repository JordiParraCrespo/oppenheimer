import { Inject } from '@nestjs/common';
import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { requireOrganization } from '@oppenheimer/backend-authz';
import { AppError, Clock } from '@oppenheimer/backend-core';
import type { BotId, OrganizationId } from '@oppenheimer/shared';
import type { FlagEvaluatorPort } from '../../../feature-flags/application/flag-evaluator.port';
import { FeatureFlagErrors } from '../../../feature-flags/domain/feature-flags.errors';
import { FLAG_EVALUATOR } from '../../../feature-flags/feature-flags.di-tokens';
import {
  ArtifactArtifactChangedError,
  ArtifactArtifactNotFoundError,
} from '../../application/artifact-errors.factory';
import { ARTIFACT_REPOSITORY } from '../../artifacts.di-tokens';
import type { ArtifactRepositoryPort } from '../../database/artifact.repository.port';
import type { ArtifactEntity } from '../../domain/artifact.entity';
import { ShareArtifactCommand } from './share-artifact.command';

/**
 * Opens an artifact's public link and answers its address, while both
 * `artifacts` and `artifact_sharing` are on for the workspace. Already
 * shared, it answers the address it has. The link opens only to the page as
 * it was decided on: a revision given with the command (a bot's approved
 * card) must still be the page, and the write itself is conditioned on the
 * page as read, so a bot's revision landing in between leaves it unshared
 * (`ARTIFACTS_004`). Of two shares at once, the loser reads the winner's
 * address back. An approval opens one link: the approvals queue runs a job
 * again when it died after the share and before its result was saved, and
 * that run must not reopen a link the person stopped meanwhile, so it is
 * refused the same way, and the write is conditioned on it too. An approval
 * that gets back a link already open is recorded against it as well, so its
 * run again after the person stops that link opens nothing either.
 */
@CommandHandler(ShareArtifactCommand)
export class ShareArtifactCommandHandler implements ICommandHandler<ShareArtifactCommand, string> {
  constructor(
    @Inject(ARTIFACT_REPOSITORY) private readonly artifacts: ArtifactRepositoryPort,
    @Inject(FLAG_EVALUATOR) private readonly flags: FlagEvaluatorPort,
    private readonly clock: Clock,
  ) {}

  async execute(command: ShareArtifactCommand): Promise<string> {
    const { organizationId, artifactId, botId, revision, approvalId } = command;
    requireOrganization(organizationId);
    for (const key of ['artifacts', 'artifact_sharing'] as const) {
      if (!this.flags.isEnabled(key, { organizationId })) {
        throw new AppError(FeatureFlagErrors.FEATURE_DISABLED, { detail: `${key} is off` });
      }
    }
    const artifact = await this.load(organizationId, artifactId, botId);
    const decided = revision ?? artifact.revision;
    if (artifact.revision !== decided || artifact.spentBy(approvalId)) throw changed(artifactId);
    if (artifact.shareSlug !== null) return this.answerOpen(artifact, approvalId);
    const minted = artifact.share(approvalId, this.clock.now().toDate());
    if (await this.artifacts.saveShare(artifact, approvalId)) return minted;
    const current = await this.load(organizationId, artifactId, botId);
    if (current.revision !== decided || current.shareSlug === null || current.spentBy(approvalId)) {
      throw changed(artifactId);
    }
    return this.answerOpen(current, approvalId);
  }

  /** The link already open, once a bot's approval is recorded against it. */
  private async answerOpen(artifact: ArtifactEntity, approvalId: string | null): Promise<string> {
    const slug = artifact.shareSlug;
    if (slug === null) throw changed(artifact.id);
    if (approvalId === null || artifact.shareApprovalIds.includes(approvalId)) return slug;
    if (await this.artifacts.saveShareApproval(artifact, approvalId)) return slug;
    throw changed(artifact.id);
  }

  private async load(
    organizationId: OrganizationId,
    artifactId: string,
    botId: BotId | null,
  ): Promise<ArtifactEntity> {
    const found = await this.artifacts.findOne(organizationId, artifactId);
    if (found.isNone()) throw notFound(artifactId);
    const artifact = found.unwrap();
    if (botId !== null && !artifact.isPublishedBy(botId)) throw notFound(artifactId);
    return artifact;
  }
}

function notFound(artifactId: string): AppError {
  return new ArtifactArtifactNotFoundError({ detail: `No artifact ${artifactId}` });
}

function changed(artifactId: string): AppError {
  return new ArtifactArtifactChangedError({
    detail: `Artifact ${artifactId} changed since the share was decided`,
  });
}
