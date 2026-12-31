import { Inject, Injectable } from '@nestjs/common';
import type { AccessScope } from '@oppenheimer/backend-authz';
import { AppError } from '@oppenheimer/backend-core';
import type { ProjectId } from '@oppenheimer/shared';
import type { ProjectLookupPort } from '../../projects/application/project-lookup.port';
import { ProjectErrors } from '../../projects/domain/projects.errors';
import { PROJECT_LOOKUP } from '../../projects/projects.di-tokens';

/**
 * Which repositories a project holds, for reads narrowed to one, by GitHub's
 * id: a repository is the project's whichever way the workspace reads it,
 * through the App or a person's token. Read through the projects module's
 * scoped lookup, never its rows.
 */
@Injectable()
export class ProjectRepositoriesResolver {
  constructor(
    @Inject(PROJECT_LOOKUP)
    private readonly projects: ProjectLookupPort,
  ) {}

  /**
   * A project the caller cannot see (missing, archived, another workspace's)
   * is not found, the same refusal for each, so the answer never says
   * whether the id exists elsewhere.
   */
  async githubRepoIdsOf(scope: AccessScope, projectId: ProjectId): Promise<Set<string>> {
    const found = await this.projects.findOneById(scope, projectId);
    if (found.isNone()) {
      throw new AppError(ProjectErrors.NOT_FOUND, { detail: `No project with id ${projectId}` });
    }
    return new Set(found.unwrap().repositories.map((repository) => repository.githubRepoId));
  }
}
