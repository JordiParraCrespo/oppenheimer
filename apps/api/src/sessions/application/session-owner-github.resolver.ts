import { Injectable } from '@nestjs/common';
import { QueryBus } from '@nestjs/cqrs';
import type { UserId } from '@oppenheimer/shared';
import { FindGithubUserIdsQuery } from '../../github/queries/find-github-user-ids/find-github-user-ids.query';

/**
 * The GitHub accounts a session's owner acts as, by GitHub's user id. None
 * when none is known or they cannot be read: a caller that skips work for
 * the owner's own account then skips nothing.
 */
@Injectable()
export class SessionOwnerGithubResolver {
  constructor(private readonly queryBus: QueryBus) {}

  async idsOf(userId: UserId): Promise<readonly string[]> {
    try {
      return await this.queryBus.execute<FindGithubUserIdsQuery, string[]>(
        new FindGithubUserIdsQuery({ userId }),
      );
    } catch {
      return [];
    }
  }
}
