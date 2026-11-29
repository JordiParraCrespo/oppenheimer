import { Inject, Injectable } from '@nestjs/common';
import { QueryBus } from '@nestjs/cqrs';
import { SCOPE_RESOLVER, type ScopeResolverPort } from '@oppenheimer/backend-authz';
import { FindGithubLoginQuery } from '../../github/queries/find-github-login/find-github-login.query';

/**
 * The GitHub login a session's owner is known by here, read in their own
 * scope, never elevated. Null when none is known or it cannot be read: a
 * caller that skips work for the owner's own login then skips nothing.
 */
@Injectable()
export class SessionOwnerLoginResolver {
  constructor(
    @Inject(SCOPE_RESOLVER) private readonly scopes: ScopeResolverPort,
    private readonly queryBus: QueryBus,
  ) {}

  async loginOf(organizationId: string, userId: string): Promise<string | null> {
    try {
      const scope = await this.scopes.resolve({
        userId,
        organizationId,
        isPlatformAdmin: false,
        hasFullAccess: false,
      });
      return await this.queryBus.execute<FindGithubLoginQuery, string | null>(
        new FindGithubLoginQuery({ scope }),
      );
    } catch {
      return null;
    }
  }
}
