import { Inject } from '@nestjs/common';
import { type IQueryHandler, QueryHandler } from '@nestjs/cqrs';
import { AppError } from '@oppenheimer/backend-core';
import type { FlagEvaluatorPort } from '../../../feature-flags/application/flag-evaluator.port';
import { FLAG_EVALUATOR } from '../../../feature-flags/feature-flags.di-tokens';
import { ARTIFACT_REPOSITORY } from '../../artifacts.di-tokens';
import type { ArtifactRepositoryPort } from '../../database/artifact.repository.port';
import { ArtifactsErrors } from '../../domain/artifacts.errors';
import { FindSharedArtifactQuery, type SharedArtifactRead } from './find-shared-artifact.query';

/**
 * The page at a public address, for anyone who has it. Its workspace's flags
 * decide, not the caller's (who may be nobody): with `artifacts` or
 * `artifact_sharing` off there, the address opens nothing, as one that was
 * never shared. Whether its HTML runs is its workspace's `visual_html` too,
 * answered with the page, so a reader elsewhere cannot run what the owner
 * turned off.
 */
@QueryHandler(FindSharedArtifactQuery)
export class FindSharedArtifactQueryHandler
  implements IQueryHandler<FindSharedArtifactQuery, SharedArtifactRead>
{
  constructor(
    @Inject(ARTIFACT_REPOSITORY) private readonly artifacts: ArtifactRepositoryPort,
    @Inject(FLAG_EVALUATOR) private readonly flags: FlagEvaluatorPort,
  ) {}

  async execute({ slug }: FindSharedArtifactQuery): Promise<SharedArtifactRead> {
    const found = await this.artifacts.findByShareSlug(slug);
    const artifact = found.isSome() ? found.unwrap() : null;
    const workspace = { organizationId: artifact?.organizationId };
    if (
      !artifact ||
      !this.flags.isEnabled('artifacts', workspace) ||
      !this.flags.isEnabled('artifact_sharing', workspace)
    ) {
      throw new AppError(ArtifactsErrors.SHARED_ARTIFACT_NOT_FOUND);
    }
    return { artifact, runsHtml: this.flags.isEnabled('visual_html', workspace) };
  }
}
