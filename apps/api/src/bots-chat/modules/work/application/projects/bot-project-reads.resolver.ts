import type { QueryBus } from '@nestjs/cqrs';
import type { AccessScope } from '@oppenheimer/backend-authz';
import { PAGINATION } from '@oppenheimer/shared';
import type {
  ProjectListFilter,
  ProjectListPage,
} from '../../../../../projects/database/project.repository.port';
import type { ProjectEntity } from '../../../../../projects/domain/project.entity';
import { encodeProjectListCursor } from '../../../../../projects/domain/project-list-cursor.policy';
import { FindProjectsQuery } from '../../../../../projects/queries/find-projects/find-projects.query';

/** How far a walk over the projects a search keeps reads: a thousand projects. */
export const PROJECT_WALK_PAGES_MAX = 10;

/** The projects a walk read, and whether it ended before the last page. */
export interface ProjectWalk {
  projects: ProjectEntity[];
  stoppedShort: boolean;
}

/**
 * The owner's projects with these ids, archived ones too, read a page of
 * {@link PAGINATION.MAX_LIMIT} ids at a time: the names a tool's answer puts
 * beside the sessions or summaries it lists. An id the owner cannot read is
 * left out, and the caller names it by its id.
 */
export async function projectsByIds(
  queryBus: QueryBus,
  scope: AccessScope,
  ids: Iterable<string>,
): Promise<ProjectEntity[]> {
  const wanted = [...new Set(ids)];
  const projects: ProjectEntity[] = [];
  for (let at = 0; at < wanted.length; at += PAGINATION.MAX_LIMIT) {
    const chunk = wanted.slice(at, at + PAGINATION.MAX_LIMIT);
    const page = await queryBus.execute<FindProjectsQuery, ProjectListPage>(
      new FindProjectsQuery({
        scope,
        filter: { includeArchived: true, ids: chunk },
        limit: chunk.length,
      }),
    );
    projects.push(...page.items);
  }
  return projects;
}

/**
 * Every project `filter` keeps, read page after page up to
 * {@link PROJECT_WALK_PAGES_MAX} pages; `stoppedShort` says it ended before the last.
 */
export async function walkProjects(
  queryBus: QueryBus,
  scope: AccessScope,
  filter: ProjectListFilter,
): Promise<ProjectWalk> {
  const projects: ProjectEntity[] = [];
  let cursor: string | undefined;
  for (let page = 0; page < PROJECT_WALK_PAGES_MAX; page += 1) {
    const answer = await queryBus.execute<FindProjectsQuery, ProjectListPage>(
      new FindProjectsQuery({ scope, filter, limit: PAGINATION.MAX_LIMIT, cursor }),
    );
    projects.push(...answer.items);
    if (!answer.next) return { projects, stoppedShort: false };
    cursor = encodeProjectListCursor(answer.next);
  }
  return { projects, stoppedShort: true };
}
