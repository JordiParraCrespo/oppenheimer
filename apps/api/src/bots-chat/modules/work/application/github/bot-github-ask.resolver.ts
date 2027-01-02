import { Inject, Injectable } from '@nestjs/common';
import { QueryBus } from '@nestjs/cqrs';
import type { AccessScope } from '@oppenheimer/backend-authz';
import type { OrganizationId, UserId } from '@oppenheimer/shared';
import type { BotListPage } from '../../../../../bots/database/bot.repository.port';
import type { BotEntity } from '../../../../../bots/domain/bot.entity';
import { BOTS_READ_MAX } from '../../../../../bots/domain/bot-list.policy';
import { FindBotsQuery } from '../../../../../bots/queries/find-bots/find-bots.query';
import type { GithubInstallationEntity } from '../../../../../github/domain/github-installation.entity';
import { FindGithubAccountIdQuery } from '../../../../../github/queries/find-github-account-id/find-github-account-id.query';
import { FindInstallationsQuery } from '../../../../../github/queries/find-installations/find-installations.query';
import type { WorkspaceLookupPort } from '../../../../../organizations/application/workspace-lookup.port';
import { WORKSPACE_LOOKUP } from '../../../../../organizations/organizations.di-tokens';
import type { BotOwnerScopePort } from '../../../../application/turns/bot-owner-scope.port';
import { BOT_OWNER_SCOPE } from '../../../../bots-chat.di-tokens';
import { askedBotNames } from '../../domain/github/bot-github-ask.policy';
import { BotRepositoryLookupResolver } from './bot-repository-lookup.resolver';

/** What of an ask names the bot asked: its label, or the comment that mentions one. */
type GithubAskNaming = Parameters<typeof askedBotNames>[0];

/** The workspace's owner, as an ask on GitHub is checked against them. */
export interface GithubAskOwner {
  userId: UserId;
  scope: AccessScope;
  /** Their GitHub user id, or null when they connected no account here (nobody can then ask). */
  githubUserId: string | null;
}

/**
 * What an ask on GitHub reads beyond the event: who owns the workspace and
 * their GitHub account, the bots they made, and which of the workspace's
 * installations covers the repository the ask was made in. Every read is in
 * the owner's scope, as the turn it queues acts.
 */
@Injectable()
export class BotGithubAskResolver {
  constructor(
    @Inject(WORKSPACE_LOOKUP) private readonly workspaces: WorkspaceLookupPort,
    @Inject(BOT_OWNER_SCOPE) private readonly owners: BotOwnerScopePort,
    private readonly queryBus: QueryBus,
    private readonly repositories: BotRepositoryLookupResolver,
  ) {}

  async owner(organizationId: OrganizationId): Promise<GithubAskOwner | null> {
    const userId = await this.workspaces.ownerOf(organizationId);
    if (!userId) return null;
    const [scope, githubUserId] = await Promise.all([
      this.owners.resolve(organizationId, userId),
      this.queryBus.execute<FindGithubAccountIdQuery, string | null>(
        new FindGithubAccountIdQuery({ userId }),
      ),
    ]);
    if (!scope) return null;
    return { userId, scope, githubUserId };
  }

  /**
   * The bots the owner made whose names the ask could be naming
   * (`askedBotNames`): only those answer them. Asked of the database by name,
   * so a bot past any page of theirs is found.
   */
  async botsAsked(owner: GithubAskOwner, ask: GithubAskNaming): Promise<BotEntity[]> {
    const names = askedBotNames(ask);
    if (names.length === 0) return [];
    const bots = await this.queryBus.execute<FindBotsQuery, BotListPage>(
      new FindBotsQuery({
        scope: owner.scope,
        filter: { names, createdByUserId: owner.userId },
        limit: BOTS_READ_MAX,
      }),
    );
    return bots.items;
  }

  /** The id of the usable installation that covers the repository, or null for none. */
  async installationCovering(scope: AccessScope, githubRepoId: number): Promise<string | null> {
    const installations = await this.queryBus.execute<
      FindInstallationsQuery,
      GithubInstallationEntity[]
    >(new FindInstallationsQuery({ scope }));
    const usable = installations.filter((installation) => installation.isUsable);
    const { found, failures } = await this.repositories.find(
      scope,
      usable.map((installation) => installation.id),
      githubRepoId,
    );
    // Unread is not uncovered: the event is delivered again rather than ignored.
    if (!found && failures.length > 0) throw failures[0];
    return found?.installationId ?? null;
  }
}
