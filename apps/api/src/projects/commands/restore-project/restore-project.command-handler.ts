import { Inject } from '@nestjs/common';
import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { Clock } from '@oppenheimer/backend-core';
import { ProjectNotFoundError } from '../../application/project-errors.factory';
import type { ProjectRepositoryPort } from '../../database/project.repository.port';
import { PROJECT_REPOSITORY } from '../../projects.di-tokens';
import { RestoreProjectCommand, type RestoreProjectResult } from './restore-project.command';

/**
 * Brings an archived project back: work can be listed in it again. The same row
 * returns with its slug, so nothing is reissued and no grant moves. Restoring an
 * active project is the same outcome as restoring an archived one, so a retried
 * request is not a conflict. The automations its archive paused stay paused,
 * for the person to resume.
 */
@CommandHandler(RestoreProjectCommand)
export class RestoreProjectCommandHandler
  implements ICommandHandler<RestoreProjectCommand, RestoreProjectResult>
{
  constructor(
    @Inject(PROJECT_REPOSITORY)
    private readonly projects: ProjectRepositoryPort,
    private readonly clock: Clock,
  ) {}

  async execute(command: RestoreProjectCommand): Promise<RestoreProjectResult> {
    const outcome = await this.projects.restoreIfArchived(
      command.scope,
      command.projectId,
      this.clock.now().toDate(),
    );
    if (outcome.result === 'not-found') {
      throw new ProjectNotFoundError({
        detail: `No project with id ${command.projectId}`,
      });
    }
    return { project: outcome.project, restored: outcome.result === 'restored' };
  }
}
