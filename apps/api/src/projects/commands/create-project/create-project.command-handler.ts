import { Inject } from '@nestjs/common';
import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { requireOrganization } from '@oppenheimer/backend-authz';
import { newId } from '@oppenheimer/backend-ddd';
import type { ProjectId } from '@oppenheimer/shared';
import {
  ProjectNameReservedError,
  ProjectSlugUnavailableError,
} from '../../application/project-errors.factory';
import { ProjectSettingsResolver } from '../../application/project-settings.resolver';
import type { ProjectRepositoryPort } from '../../database/project.repository.port';
import { isReservedProjectName, ProjectEntity } from '../../domain/project.entity';
import { projectSlugCandidates } from '../../domain/project-slug.policy';
import { PROJECT_REPOSITORY } from '../../projects.di-tokens';
import { CreateProjectCommand } from './create-project.command';

/**
 * Creates a project a person asked for: a name, the repositories it holds and the
 * defaults a new session is offered.
 * The only other project is the workspace's Unassigned, which it is given.
 *
 * The slug is derived from the name, once. The id is minted first so the fallback slug
 * derives from the row itself; the only race is the slug, and the database's unique
 * constraint answers it rather than a check-then-act here. Answers the project's id.
 */
@CommandHandler(CreateProjectCommand)
export class CreateProjectCommandHandler
  implements ICommandHandler<CreateProjectCommand, ProjectId>
{
  constructor(
    @Inject(PROJECT_REPOSITORY)
    private readonly projects: ProjectRepositoryPort,
    private readonly settings: ProjectSettingsResolver,
  ) {}

  async execute({ scope, input }: CreateProjectCommand): Promise<ProjectId> {
    const { organizationId } = scope;
    requireOrganization(organizationId);
    if (isReservedProjectName(input.name)) {
      throw new ProjectNameReservedError({
        detail: `“${input.name}” would list as a second Unassigned project`,
      });
    }

    await this.settings.assertUsableHost(scope, input.defaultHostId);
    const repositories = await this.settings.repositories(scope, input.repositories);

    const id = newId<ProjectId>();
    for (const slug of projectSlugCandidates(input.name, id)) {
      const project = ProjectEntity.createNew({
        id,
        organizationId,
        name: input.name,
        slug,
        repositories,
        createdByUserId: scope.userId,
        defaultHostId: input.defaultHostId ?? null,
        defaultAgent: input.defaultAgent ?? null,
      });
      if ((await this.projects.insert(project)) === 'inserted') return project.id;
    }

    throw new ProjectSlugUnavailableError({
      detail: `Every slug derived from “${input.name}” is taken`,
    });
  }
}
