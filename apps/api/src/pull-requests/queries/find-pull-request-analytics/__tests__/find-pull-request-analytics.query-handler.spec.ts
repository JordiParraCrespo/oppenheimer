import type { AccessScope } from '@oppenheimer/backend-authz';
import { AppError } from '@oppenheimer/backend-core';
import { None, Some } from 'oxide.ts';
import { describe, expect, it, vi } from 'vitest';
import type { WorkspaceRepository } from '../../../../github/application/pull-request-access.port';
import type { PullRequestDirectoryPort } from '../../../../github/application/pull-request-directory.port';
import type { PullRequestListingPort } from '../../../../github/application/pull-request-listing.port';
import type { ProjectLookupPort } from '../../../../projects/application/project-lookup.port';
import { ProjectEntity } from '../../../../projects/domain/project.entity';
import type { ProjectRepositoryProps } from '../../../../projects/domain/project-repositories.policy';
import { ProjectRepositoriesResolver } from '../../../application/project-repositories.resolver';
import type { WatchedRepositoriesResolver } from '../../../application/watched-repositories.resolver';
import { PullRequestMapper } from '../../../pull-request.mapper';
import { FindPullRequestAnalyticsQuery } from '../find-pull-request-analytics.query';
import { FindPullRequestAnalyticsQueryHandler } from '../find-pull-request-analytics.query-handler';

const SCOPE: AccessScope = {
  userId: 'user-1',
  organizationId: 'org-1',
  teamIds: [],
  grants: new Map(),
  bypass: false,
};

const PROJECT_ID = '11111111-1111-4111-8111-111111111111';

const repository = (githubRepoId: number, fullName: string): WorkspaceRepository => ({
  kind: 'installation',
  installationId: 'installation-1',
  githubRepoId,
  name: fullName.split('/')[1] as string,
  fullName,
  defaultBranch: 'main',
  private: false,
});

const WEB = repository(1, 'acme/web');
const API = repository(2, 'acme/api');
// A repository watched through a person's token: the same GitHub repository
// as a project's App-read one, by GitHub's id.
const DOCS_BY_TOKEN: WorkspaceRepository = {
  kind: 'tokens',
  githubRepoId: 3,
  name: 'docs',
  fullName: 'acme/docs',
  defaultBranch: 'main',
  private: false,
};

const held = (githubRepoId: number): ProjectRepositoryProps => ({
  installationId: 'installation-1',
  githubRepoId: String(githubRepoId),
  repositoryFullName: `acme/${githubRepoId}`,
  baseBranch: 'main',
  isDefault: true,
});

// The first repository is the default, as a project holding any must have one.
const projectHolding = (repositories: ProjectRepositoryProps[]) =>
  ProjectEntity.create({
    id: PROJECT_ID,
    props: {
      organizationId: 'org-1',
      name: 'Website',
      slug: 'website',
      archivedAt: null,
      createdByUserId: 'user-1',
      repositories: repositories.map((row, i) => ({ ...row, isDefault: i === 0 })),
      defaultHostId: null,
      defaultAgent: null,
      isUnassigned: false,
    },
  });

function handlerWith({
  project,
  watched = [WEB, API, DOCS_BY_TOKEN],
}: {
  project?: ProjectEntity | null;
  watched?: WorkspaceRepository[];
}) {
  const findOneById = vi.fn().mockResolvedValue(project ? Some(project) : None);
  const listings = {
    readBudget: vi.fn().mockReturnValue({}),
    openPullRequests: vi.fn(async (_scope, read: WorkspaceRepository) => ({
      repository: read,
      snapshots: [],
      deferred: 0,
      gaps: [],
    })),
    closedPullRequests: vi.fn().mockResolvedValue({ pulls: [], counted: [], complete: true }),
  };
  const handler = new FindPullRequestAnalyticsQueryHandler(
    { viewerLogin: vi.fn().mockResolvedValue('me') } as unknown as PullRequestDirectoryPort,
    listings as unknown as PullRequestListingPort,
    {
      anyWatched: vi.fn().mockResolvedValue(watched.length > 0),
      watched: vi.fn().mockResolvedValue(watched),
    } as unknown as WatchedRepositoriesResolver,
    new PullRequestMapper(),
    new ProjectRepositoriesResolver({ findOneById } as unknown as ProjectLookupPort),
  );
  return { handler, listings, findOneById };
}

const query = (projectId?: string) =>
  new FindPullRequestAnalyticsQuery({ scope: SCOPE, range: 'week', timeZone: 'UTC', projectId });

const readRepositories = (listings: ReturnType<typeof handlerWith>['listings']) =>
  (listings.closedPullRequests.mock.calls[0]?.[1] as WorkspaceRepository[] | undefined)?.map(
    (read) => read.fullName,
  );

// The GitHub tab narrowed to a project counts that project's pull requests and
// nobody else's. Dropping the filter would draw every watched repository under
// the project's name; a filter that matched on the address and not GitHub's id
// would drop a repository the person watches through their own token.
describe('FindPullRequestAnalyticsQueryHandler, narrowed to a project', () => {
  it('reads only the watched repositories the project holds, whichever way they are read', async () => {
    const { handler, listings } = handlerWith({
      project: projectHolding([held(1), held(3), held(9)]),
    });

    const answer = await handler.execute(query(PROJECT_ID));

    expect(readRepositories(listings)).toEqual(['acme/web', 'acme/docs']);
    expect(listings.openPullRequests).toHaveBeenCalledTimes(2);
    expect(answer.project).toEqual({ repositories: 3, watched: 2 });
  });

  it('reads every watched repository, and names no project, when none is asked for', async () => {
    const { handler, listings, findOneById } = handlerWith({});

    const answer = await handler.execute(query());

    expect(readRepositories(listings)).toEqual(['acme/web', 'acme/api', 'acme/docs']);
    expect(findOneById).not.toHaveBeenCalled();
    expect(answer.project).toBeNull();
  });

  // A project the scoped lookup cannot see is missing or another workspace's:
  // the same refusal either way, so the answer never confirms the id exists.
  it('refuses a project the caller cannot see as not found, before asking GitHub', async () => {
    const { handler, listings } = handlerWith({ project: null });

    await expect(handler.execute(query(PROJECT_ID))).rejects.toMatchObject({
      code: 'PROJECTS_001',
    });
    await expect(handler.execute(query(PROJECT_ID))).rejects.toBeInstanceOf(AppError);
    expect(listings.closedPullRequests).not.toHaveBeenCalled();
  });

  it('answers a project with no repositories as an empty period that says so, without asking GitHub', async () => {
    const { handler, listings } = handlerWith({ project: projectHolding([]) });

    const answer = await handler.execute(query(PROJECT_ID));

    expect(answer.project).toEqual({ repositories: 0, watched: 0 });
    expect(answer.created).toEqual({ value: 0, previous: 0 });
    expect(listings.readBudget).not.toHaveBeenCalled();
  });

  it('answers a project none of whose repositories is watched as empty, with what it holds', async () => {
    const { handler, listings } = handlerWith({ project: projectHolding([held(9)]) });

    const answer = await handler.execute(query(PROJECT_ID));

    expect(answer.project).toEqual({ repositories: 1, watched: 0 });
    expect(listings.closedPullRequests).not.toHaveBeenCalled();
  });
});
