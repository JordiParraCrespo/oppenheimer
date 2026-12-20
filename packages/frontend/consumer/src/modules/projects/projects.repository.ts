import {
  type CreateProjectRequest,
  heyApiSdk,
  type ProjectResponseDto,
  type UpdateProjectRequest,
} from '@oppenheimer/api-client';
import { callApi, searchQueryOf, walkPages } from '@oppenheimer/frontend-core';
import { isCodingAgentId } from '@oppenheimer/shared/agents';
import { PAGINATION } from '@oppenheimer/shared/constants';
import { PROJECTS_QUERY_MAX } from '@oppenheimer/shared/schemas/project';
import { injectable } from 'inversify';
import { repositoryKey } from '../installations/repository-key';
import {
  type CreateProjectInput,
  ProjectEntity,
  type ProjectListFilter,
  type ProjectPage,
  type ProjectRepositoryInput,
  type ProjectWalk,
  type UpdateProjectInput,
} from './project.entity';
import { ProjectsErrors } from './projects.errors';

function toEntity(data: ProjectResponseDto): ProjectEntity {
  return new ProjectEntity(
    data.id,
    data.name,
    data.slug,
    data.isUnassigned,
    data.defaultHostId ?? null,
    isCodingAgentId(data.defaultAgent) ? data.defaultAgent : null,
    data.repositories.map((repository) => ({
      id: repositoryKey({
        installationId: repository.installationId,
        githubRepoId: Number(repository.githubRepoId),
      }),
      installationId: repository.installationId,
      githubRepoId: repository.githubRepoId,
      fullName: repository.repositoryFullName,
      isDefault: repository.isDefault,
      baseBranch: repository.baseBranch,
    })),
    new Date(data.createdAt),
    new Date(data.updatedAt),
  );
}

function toRepositoryRows(rows: ProjectRepositoryInput[]): CreateProjectRequest['repositories'] {
  return rows.map((row) => ({
    installationId: row.installationId,
    githubRepoId: row.githubRepoId,
    isDefault: row.isDefault,
    baseBranch: row.baseBranch,
  }));
}

function toCreateRequest(input: CreateProjectInput): CreateProjectRequest {
  return {
    name: input.name,
    repositories: toRepositoryRows(input.repositories),
    ...(input.defaultHostId ? { defaultHostId: input.defaultHostId } : {}),
    ...(input.defaultAgent ? { defaultAgent: input.defaultAgent } : {}),
  };
}

function toUpdateRequest(input: UpdateProjectInput): UpdateProjectRequest {
  return {
    ...(input.name !== undefined ? { name: input.name } : {}),
    ...(input.repositories !== undefined
      ? { repositories: toRepositoryRows(input.repositories) }
      : {}),
    ...(input.defaultHostId !== undefined ? { defaultHostId: input.defaultHostId } : {}),
    ...(input.defaultAgent !== undefined ? { defaultAgent: input.defaultAgent } : {}),
  };
}

/** How far {@link ProjectsRepository.findEvery} walks: a thousand projects. */
const WALK_PAGES_MAX = 10;

@injectable()
export class ProjectsRepository {
  /**
   * One page of the workspace's projects, newest first, narrowed to `q` when
   * it is set (a name, or a repository's `owner/repo`, as the API matches it;
   * `unassigned` says the console's label for Unassigned matched too). Without
   * `cursor` it is the first page.
   */
  findPage(filter: ProjectListFilter = {}): Promise<ProjectPage> {
    return callApi(ProjectsErrors.FETCH_LIST_FAILED, async (api) => {
      const q = filter.q ? searchQueryOf(filter.q, PROJECTS_QUERY_MAX) : '';
      const data = await api.body(
        heyApiSdk.findProjects({
          query: {
            ...(q ? { q } : {}),
            ...(q && filter.unassigned ? { unassigned: 'true' as const } : {}),
            ...(filter.slugs?.length ? { slugs: filter.slugs.join(',') } : {}),
            ...(filter.cursor ? { cursor: filter.cursor } : {}),
            ...(filter.limit ? { limit: filter.limit } : {}),
          },
        }),
        (body) => Array.isArray(body.data),
      );
      return { items: data.data.map(toEntity), total: data.meta.total, next: data.meta.nextCursor };
    });
  }

  /**
   * Every project of the workspace, newest first, walked a page at a time at
   * the largest page the API allows, up to {@link WALK_PAGES_MAX} pages: what
   * the readers that name a project by its id, or group by it, look it up in.
   * The first page failing is the read failing; a later one, or reaching the
   * bound, keeps what was read and says it stopped short.
   */
  findEvery(): Promise<ProjectWalk> {
    return walkPages({
      readPage: async (cursor?: string) => {
        const page = await this.findPage({ cursor, limit: PAGINATION.MAX_LIMIT });
        return { items: page.items, next: page.next };
      },
      maxPages: WALK_PAGES_MAX,
      stoppedShort: ProjectsErrors.LIST_STOPPED_SHORT,
      keyOf: (project) => project.id,
    });
  }

  /** One project, by its id: a pick that is not on the page a picker holds. */
  findById(id: string): Promise<ProjectEntity> {
    return callApi(ProjectsErrors.FETCH_FAILED, async (api) => {
      const data = await api.body(heyApiSdk.findProject({ path: { id } }));
      return toEntity(data);
    });
  }

  create(input: CreateProjectInput): Promise<ProjectEntity> {
    return callApi(ProjectsErrors.CREATE_FAILED, async (api) => {
      const data = await api.body(heyApiSdk.createProject({ body: toCreateRequest(input) }));
      return toEntity(data);
    });
  }

  update(id: string, input: UpdateProjectInput): Promise<ProjectEntity> {
    return callApi(ProjectsErrors.UPDATE_FAILED, async (api) => {
      const data = await api.body(
        heyApiSdk.updateProject({
          path: { id },
          body: toUpdateRequest(input),
        }),
      );
      return toEntity(data);
    });
  }

  archive(id: string): Promise<ProjectEntity> {
    return callApi(ProjectsErrors.ARCHIVE_FAILED, async (api) => {
      const data = await api.body(heyApiSdk.archiveProject({ path: { id } }));
      return toEntity(data);
    });
  }
}
