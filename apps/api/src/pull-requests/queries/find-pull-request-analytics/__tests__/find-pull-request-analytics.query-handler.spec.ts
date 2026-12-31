import type { AccessScope } from '@oppenheimer/backend-authz';
import { AppError, Duration, systemClock, Time } from '@oppenheimer/backend-core';
import type { ProjectId } from '@oppenheimer/shared';
import { None, Some } from 'oxide.ts';
import { describe, expect, it, vi } from 'vitest';
import { testId } from '../../../../__tests__/ids.spec-support';
import {
  pullRequestDirectoryFake,
  pullRequestListingFake,
} from '../../../../github/__tests__/github-ports.spec-support';
import type { WorkspaceRepository } from '../../../../github/application/pull-requests/pull-request-access.port';
import type { PullRequestListingPort } from '../../../../github/application/pull-requests/pull-request-listing.port';
import { projectLookupFake } from '../../../../projects/__tests__/projects-ports.spec-support';
import { ProjectEntity } from '../../../../projects/domain/project.entity';
import type { ProjectRepositoryProps } from '../../../../projects/domain/project-repositories.policy';
import type { SessionPullActivityReader } from '../../../../sessions/database/session-pull-activity.repository.port';
import { watchedRepositoriesResolverFake } from '../../../__tests__/pull-requests-collaborators.spec-support';
import {
  ciFindingRepositoryFake,
  reviewSessionRepositoryFake,
} from '../../../__tests__/pull-requests-ports.spec-support';
import { KeptAnalyticsResolver } from '../../../application/kept-analytics.resolver';
import { ProjectRepositoriesResolver } from '../../../application/project-repositories.resolver';
import { PullRequestKeptAnalyticsResponseMapper } from '../../../dtos/pull-request-kept-analytics-response.mapper';
import { PullRequestLiveAnalyticsResponseMapper } from '../../../dtos/pull-request-live-analytics-response.mapper';
import { FindPullRequestAnalyticsQuery } from '../find-pull-request-analytics.query';
import { FindPullRequestAnalyticsQueryHandler } from '../find-pull-request-analytics.query-handler';

const SCOPE: AccessScope = {
  userId: testId('user-1'),
  organizationId: testId('org-1'),
  teamIds: [],
  grants: new Map(),
  bypass: false,
};

const PROJECT_ID = testId<ProjectId>('11111111-1111-4111-8111-111111111111');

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
      organizationId: testId('org-1'),
      name: 'Website',
      slug: 'website',
      archivedAt: null,
      createdByUserId: testId('user-1'),
      repositories: repositories.map((row, i) => ({ ...row, isDefault: i === 0 })),
      defaultHostId: null,
      defaultAgent: null,
      isUnassigned: false,
    },
  });

function handlerWith({
  project,
  watched = [WEB, API, DOCS_BY_TOKEN],
  counted = [],
  followed = [],
}: {
  project?: ProjectEntity | null;
  watched?: WorkspaceRepository[];
  counted?: { githubRepoId: number; number: number; merged: boolean }[];
  followed?: { githubRepoId: number; number: number }[];
}) {
  const findOneById = vi.fn().mockResolvedValue(project ? Some(project) : None);
  const listings = {
    readBudget: vi.fn().mockReturnValue({}),
    openPullRequests: vi.fn<PullRequestListingPort['openPullRequests']>(async (_scope, read) => ({
      repository: read,
      snapshots: [],
      deferred: 0,
      listed: [],
      gaps: [],
      stoppedShort: false,
    })),
    closedPullRequests: vi.fn().mockResolvedValue({ pulls: [], counted, complete: true }),
  };
  const findings = {
    tallyIn: vi.fn().mockResolvedValue([]),
    latestIn: vi.fn().mockResolvedValue([]),
  };
  const reviews = { startedIn: vi.fn().mockResolvedValue({ items: [], next: null }) };
  const sessions = {
    followedPulls: vi
      .fn()
      .mockResolvedValue(
        followed.map((pull) => ({ ...pull, firstFollowedAt: new Date('2026-12-05T10:00:00Z') })),
      ),
    endings: vi.fn().mockResolvedValue([]),
    starts: vi.fn().mockResolvedValue([]),
  } satisfies SessionPullActivityReader;
  const handler = new FindPullRequestAnalyticsQueryHandler(
    pullRequestDirectoryFake({ viewerLogin: vi.fn().mockResolvedValue('me') }),
    pullRequestListingFake(listings),
    watchedRepositoriesResolverFake({
      anyWatched: vi.fn().mockResolvedValue(watched.length > 0),
      watched: vi.fn().mockResolvedValue(watched),
    }),
    new PullRequestLiveAnalyticsResponseMapper(),
    new PullRequestKeptAnalyticsResponseMapper(),
    new ProjectRepositoriesResolver(projectLookupFake({ findOneById })),
    new KeptAnalyticsResolver(
      ciFindingRepositoryFake(findings),
      reviewSessionRepositoryFake(reviews),
      sessions,
    ),
    systemClock,
  );
  return { handler, listings, findOneById, findings, reviews, sessions };
}

const query = (projectId?: ProjectId) =>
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

  // Regression: a repository with more open pull requests than are listed drew its waiting figures as whole.
  it('is not complete when one repository’s open listing stopped short', async () => {
    const { handler, listings } = handlerWith({});
    await expect(handler.execute(query())).resolves.toMatchObject({ complete: true });

    listings.openPullRequests.mockImplementationOnce(async (_scope, read) => ({
      repository: read,
      snapshots: [],
      deferred: 0,
      listed: [],
      gaps: [],
      stoppedShort: true,
    }));

    await expect(handler.execute(query())).resolves.toMatchObject({ complete: false });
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

    expect(answer.range).toBe('week');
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

// The figures from our own rows count the same repositories as GitHub's: a
// project's CI diagnoses, followed pull requests and review sessions, not the
// workspace's. Reading them unnarrowed would draw another project's failures
// under this one's name.
describe('FindPullRequestAnalyticsQueryHandler, from what Oppenheimer keeps', () => {
  it('reads the diagnoses, follows and review sessions of the repositories the live read takes', async () => {
    const { handler, findings, reviews, sessions } = handlerWith({
      project: projectHolding([held(1), held(3), held(9)]),
    });

    await handler.execute(query(PROJECT_ID));

    for (const read of [
      findings.tallyIn.mock.calls[0]?.[1],
      reviews.startedIn.mock.calls[0]?.[1],
    ]) {
      expect(read?.githubRepoIds).toEqual(['1', '3']);
    }
    expect(sessions.followedPulls.mock.calls[0]?.[0].githubRepoIds).toEqual([1, 3]);
  });

  // A followed pull request is matched by its repository and number: by the
  // number alone, #7 merged in one repository would merge #7 in another.
  it('counts a followed pull request merged only when that repository’s one merged', async () => {
    const { handler } = handlerWith({
      followed: [
        { githubRepoId: 1, number: 7 },
        { githubRepoId: 2, number: 7 },
        { githubRepoId: 2, number: 8 },
      ],
      counted: [
        { githubRepoId: 1, number: 7, merged: true },
        { githubRepoId: 2, number: 8, merged: false },
      ],
    });

    const answer = await handler.execute(query());

    expect(answer.agentFunnel).toEqual({
      followed: 3,
      merged: 1,
      closed: 1,
      notClosed: 1,
      mergedShare: 1 / 3,
    });
  });

  // The review link is written once the session was created and named, so an
  // agent can stop before it. Timed from the link, that stop falls before the
  // start and the finished review reads as open forever.
  it('times a review from its session’s creation, so a stop before the link still finishes it', async () => {
    const { handler, reviews, sessions } = handlerWith({});
    const sessionId = '6d2f1c64-0a8f-4c55-9a52-3b1e5a1f0c11';
    const created = Time.now().subtract(Duration.hours(1)).toDate();
    reviews.startedIn.mockResolvedValue({
      items: [
        {
          sessionId,
          installationId: 'installation',
          githubRepoId: 1,
          number: 7,
          repository: 'acme/web',
          title: 'Fix the redirect',
          headRef: 'fix/redirect',
          createdAt: Time.fromDate(created).add(Duration.minutes(30)).toDate(),
        },
      ],
      next: null,
    });
    sessions.starts.mockResolvedValue([{ sessionId, createdAt: created }]);
    sessions.endings.mockResolvedValue([
      {
        sessionId,
        kind: 'session.stopped',
        occurredAt: Time.fromDate(created).add(Duration.minutes(15)).toDate(),
      },
    ]);

    const answer = await handler.execute(query());

    expect(answer.reviewSessions.finished).toBe(1);
    expect(answer.reviewSessions.open).toBe(0);
    expect(answer.reviewSessions.medianHours).toBe(0.25);
  });

  // The figures counted only the 500 newest and said so: past them a busy
  // quarter's median was a sample. Every batch is read now, and measured.
  it('counts and measures every review session, batch after batch', async () => {
    const { handler, reviews, sessions } = handlerWith({});
    const start = Time.now().subtract(Duration.hours(10));
    const review = (index: number) => ({
      sessionId: `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`,
      installationId: 'installation',
      githubRepoId: 1,
      number: index,
      repository: 'acme/web',
      title: `Review ${index}`,
      headRef: 'fix',
      createdAt: start.toDate(),
    });
    reviews.startedIn
      .mockResolvedValueOnce({ items: [review(1), review(2)], next: { key: 'k', id: 'i' } })
      .mockResolvedValueOnce({ items: [review(3)], next: null });
    sessions.endings.mockImplementation(async (_organization, ids: readonly string[]) =>
      ids.map((sessionId, index) => ({
        sessionId,
        kind: 'session.stopped' as const,
        occurredAt: start.add(Duration.hours(index + 1)).toDate(),
      })),
    );

    const answer = await handler.execute(query());

    expect(reviews.startedIn).toHaveBeenCalledTimes(2);
    expect(reviews.startedIn.mock.calls[1]?.[2]).toMatchObject({ after: { key: 'k', id: 'i' } });
    expect(answer.reviewSessions).toMatchObject({ started: 3, finished: 3, open: 0 });
    expect(answer.reviewSessions.latest.map((row) => row.number)).toEqual([1, 2, 3]);
  });

  it('answers an empty period with nothing kept read and nothing measured', async () => {
    const { handler, findings, sessions } = handlerWith({ watched: [] });

    const answer = await handler.execute(query());

    expect(answer.ci.flakyShare).toBeNull();
    expect(answer.agentFunnel.mergedShare).toBeNull();
    expect(answer.reviewSessions.medianHours).toBeNull();
    expect(findings.tallyIn).not.toHaveBeenCalled();
    expect(sessions.followedPulls).not.toHaveBeenCalled();
  });
});
