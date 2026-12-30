import { type IQueryHandler, QueryHandler } from '@nestjs/cqrs';
import { WatchedRepositoriesResolver } from '../../application/watched-repositories.resolver';
import type { WatchedRepositoryDto } from '../../dtos/pull-request.response.dto';
import { PullRequestResponseMapper } from '../../dtos/pull-request-response.mapper';
import { FindWatchedRepositoriesQuery } from './find-watched-repositories.query';

/** A page of repositories, and how many the filter keeps across every page. */
export interface WatchedRepositoriesPage {
  rows: WatchedRepositoryDto[];
  total: number;
}

/**
 * Watched repositories: one page of the repositories the installations and the
 * caller's tokens reach, by full name, each with whether the caller watches
 * it. GitHub answers the whole directory (cached briefly), so the API narrows,
 * counts and pages it here, and the console never holds more than a page.
 */
@QueryHandler(FindWatchedRepositoriesQuery)
export class FindWatchedRepositoriesQueryHandler
  implements IQueryHandler<FindWatchedRepositoriesQuery, WatchedRepositoriesPage>
{
  constructor(
    private readonly watched: WatchedRepositoriesResolver,
    private readonly mapper: PullRequestResponseMapper,
  ) {}

  async execute({ scope, filter }: FindWatchedRepositoriesQuery): Promise<WatchedRepositoriesPage> {
    const term = filter.q?.toLowerCase() ?? '';
    const kept = (await this.watched.all(scope))
      .filter((entry) => filter.watching === undefined || entry.watching === filter.watching)
      .filter((entry) => !term || entry.repository.fullName.toLowerCase().includes(term))
      .map((entry) => this.mapper.toWatch(entry.repository, entry.watching))
      // By name, then by id: two installations can reach repositories of one name.
      .sort((a, b) => a.fullName.localeCompare(b.fullName) || a.githubRepoId - b.githubRepoId);
    const start = (filter.page - 1) * filter.limit;
    return { rows: kept.slice(start, start + filter.limit), total: kept.length };
  }
}
