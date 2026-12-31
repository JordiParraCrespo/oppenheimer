import { Inject } from '@nestjs/common';
import { type IQueryHandler, QueryHandler } from '@nestjs/cqrs';
import { Clock } from '@oppenheimer/backend-core';
import type { PullRequestDirectoryPort } from '../../../github/application/pull-requests/pull-request-directory.port';
import type { PullRequestListingPort } from '../../../github/application/pull-requests/pull-request-listing.port';
import { PULL_REQUEST_DIRECTORY, PULL_REQUEST_LISTINGS } from '../../../github/github.di-tokens';
import { KeptAnalyticsResolver } from '../../application/kept-analytics.resolver';
import { ProjectRepositoriesResolver } from '../../application/project-repositories.resolver';
import { WatchedRepositoriesResolver } from '../../application/watched-repositories.resolver';
import { analyticsWindow, CLOSED_CEILING } from '../../domain/pull-request-analytics.policy';
import type {
  PullRequestAnalyticsProjectDto,
  PullRequestAnalyticsResponseDto,
} from '../../dtos/pull-request-analytics.response.dto';
import { PullRequestKeptAnalyticsResponseMapper } from '../../dtos/pull-request-kept-analytics-response.mapper';
import { PullRequestLiveAnalyticsResponseMapper } from '../../dtos/pull-request-live-analytics-response.mapper';
import { FindPullRequestAnalyticsQuery } from './find-pull-request-analytics.query';

/**
 * The review period against the one before, over the watched repositories:
 * computed from GitHub's own answers on each read — the open pull requests and
 * those closed since the previous period began — with nothing of them stored,
 * and beside them what we keep (`KeptAnalyticsResolver`). Medians, never means.
 */
@QueryHandler(FindPullRequestAnalyticsQuery)
export class FindPullRequestAnalyticsQueryHandler
  implements IQueryHandler<FindPullRequestAnalyticsQuery, PullRequestAnalyticsResponseDto>
{
  constructor(
    @Inject(PULL_REQUEST_DIRECTORY)
    private readonly directory: PullRequestDirectoryPort,
    @Inject(PULL_REQUEST_LISTINGS)
    private readonly listings: PullRequestListingPort,
    private readonly watched: WatchedRepositoriesResolver,
    private readonly mapper: PullRequestLiveAnalyticsResponseMapper,
    private readonly keptMapper: PullRequestKeptAnalyticsResponseMapper,
    private readonly projects: ProjectRepositoriesResolver,
    private readonly kept: KeptAnalyticsResolver,
    private readonly clock: Clock,
  ) {}

  async execute({
    scope,
    range,
    timeZone,
    projectId,
  }: FindPullRequestAnalyticsQuery): Promise<PullRequestAnalyticsResponseDto> {
    const now = this.clock.now().toDate();
    const window = analyticsWindow(range, now, timeZone);
    const empty = (project: PullRequestAnalyticsProjectDto | null) =>
      this.mapper.toResponse(
        this.mapper.toEmptyAnalytics({ range, window, now, project }),
        this.keptMapper.toResponse(this.kept.empty()),
      );
    // Looked up before anything else, so a project the caller cannot see is
    // refused the same way whatever they watch.
    const held = projectId === null ? null : await this.projects.githubRepoIdsOf(scope, projectId);
    // A period over no repository is a period of nothing, and our own rows say
    // so before GitHub is asked anything.
    if (held?.size === 0) return empty({ repositories: 0, watched: 0 });
    if (!(await this.watched.anyWatched(scope))) {
      return empty(held ? { repositories: held.size, watched: 0 } : null);
    }
    const [watched, viewerLogin] = await Promise.all([
      this.watched.watched(scope),
      this.directory.viewerLogin(scope),
    ]);
    const repositories = held
      ? watched.filter((repository) => held.has(String(repository.githubRepoId)))
      : watched;
    const project = held
      ? {
          repositories: held.size,
          watched: new Set(repositories.map((repository) => repository.githubRepoId)).size,
        }
      : null;
    if (project?.watched === 0) return empty(project);
    const openBudget = this.listings.readBudget();
    const closedBudget = this.listings.readBudget();
    // The closed reads are capped, newest first, so a page view costs the window and not the
    // installation. The counts and the day chart are the listings', which every pull request
    // has; the medians, the lane mix and the waiting breakdown are what was read, and deepen
    // over the next few reads as more parts land in the cache.
    //
    // A budget each: the waiting breakdown is the open pull requests', the lane mix and the
    // medians mostly the closed ones'. With one, a view could draw no lane mix, or the reverse.
    // Our own rows over the same repositories, read beside GitHub's.
    const [open, closed, kept] = await Promise.all([
      Promise.all(
        repositories.map((repository) =>
          this.listings.openPullRequests(scope, repository, openBudget),
        ),
      ),
      this.listings.closedPullRequests(
        scope,
        repositories,
        window.previousFrom,
        CLOSED_CEILING,
        closedBudget,
      ),
      this.kept.read(scope, window, repositories),
    ]);
    const live = this.mapper.toAnalytics({
      range,
      window,
      open: open.flatMap((read) => read.snapshots),
      closed: closed.pulls.flatMap((read) => read.snapshots),
      counted: closed.counted,
      viewerLogin,
      now,
      complete: closed.complete && !open.some((read) => read.stoppedShort),
      unreadable: this.mapper.toUnreadable([...open, ...closed.pulls]),
      project,
    });
    const answer = this.kept.answer(kept, repositories, closed.counted);
    return this.mapper.toResponse(live, this.keptMapper.toResponse(answer));
  }
}
