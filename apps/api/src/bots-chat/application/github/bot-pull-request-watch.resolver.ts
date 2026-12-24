import { Inject, Injectable } from '@nestjs/common';
import { QueryBus } from '@nestjs/cqrs';
import type { AccessScope } from '@oppenheimer/backend-authz';
import type { GithubInstallationEntity } from '../../../github/domain/github-installation.entity';
import type { GithubListRead } from '../../../github/infrastructure/github-app.port';
import { FindInstallationsQuery } from '../../../github/queries/find-installations/find-installations.query';
import { ListInstallationRepositoriesQuery } from '../../../github/queries/list-installation-repositories/list-installation-repositories.query';
import { FindPullRequestQuery } from '../../../pull-requests/queries/find-pull-request/find-pull-request.query';
import { BotSubscriptionMapper } from '../../bot-subscription.mapper';
import { BOT_SUBSCRIPTION_REPOSITORY } from '../../bots-chat.di-tokens';
import type { BotSubscriptionRepositoryPort } from '../../database/bot-subscription.repository.port';
import { BotSubscriptionEntity } from '../../domain/subscriptions/bot-subscription.entity';
import { BOT_SUBSCRIPTIONS_PER_BOT } from '../../domain/subscriptions/bot-subscription.policy';
import { promptText } from '../../domain/tools/bot-prompt-text.policy';
import { type BotToolCallContext, BotToolRefusal } from '../tools/bot-tool.factory';
import type { RepositoryView } from './bot-github-text.policy';
import type { PullRequestDetailView } from './bot-pull-request-text.policy';

/** A repository as the bot names it: GitHub's id, or `owner/name`. */
export type RepositoryHandle = number | string;

/** What a pull request watch came to: the subscription as stored, and the pull request as read. */
export interface PullRequestWatch {
  subscription: BotSubscriptionEntity;
  pull: PullRequestDetailView;
}

/**
 * A bot starts or stops following a pull request. The repository must be one
 * the owner can read: it is looked for among the repositories the workspace's
 * usable installations cover, read as the owner, as `list_repositories` reads
 * them, and the pull request is then read as the owner too, so a number that is
 * an issue, or a pull request already merged or closed, is refused before
 * anything is stored.
 */
@Injectable()
export class BotPullRequestWatchResolver {
  constructor(
    @Inject(BOT_SUBSCRIPTION_REPOSITORY)
    private readonly subscriptions: BotSubscriptionRepositoryPort,
    private readonly queries: QueryBus,
    private readonly mapper: BotSubscriptionMapper,
  ) {}

  async watch(
    context: BotToolCallContext,
    repository: RepositoryHandle,
    number: number,
    purpose: string | null,
  ): Promise<PullRequestWatch> {
    const found = await this.findRepository(context.owner, repository);
    const pull = await this.queries.execute<FindPullRequestQuery, PullRequestDetailView>(
      new FindPullRequestQuery({
        scope: context.owner,
        address: {
          kind: 'installation',
          installationId: found.installationId,
          githubRepoId: found.repository.githubRepoId,
          number,
        },
      }),
    );
    if (pull.state !== 'open') {
      throw new BotToolRefusal(
        promptText('github/tools-pull-request-watch.watch', {
          number: String(number),
          fullName: found.repository.fullName,
          state: pull.state,
        }),
      );
    }
    const ref = {
      githubRepoId: String(found.repository.githubRepoId),
      repository: found.repository.fullName,
      number,
    };
    await this.assertRoom(context, ref);
    const subscription = await this.subscriptions.subscribe(
      BotSubscriptionEntity.subscribeToPullRequest(
        this.mapper.toPullRequestSubscribeProps(context, ref, purpose),
      ),
    );
    return { subscription, pull };
  }

  /** The bot stops following it; the repository is named as it watched it, by id or by name. */
  async unwatch(
    context: BotToolCallContext,
    repository: RepositoryHandle,
    number: number,
  ): Promise<boolean> {
    const followed = (
      await this.subscriptions.findForBot(
        context.organizationId,
        context.botId,
        BOT_SUBSCRIPTIONS_PER_BOT,
      )
    ).find(
      (subscription) =>
        subscription.pullRequest?.number === number &&
        namesRepository(subscription.pullRequest, repository),
    )?.pullRequest;
    if (!followed) return false;
    return this.subscriptions.unsubscribePullRequest(
      context.organizationId,
      context.botId,
      followed,
    );
  }

  /** The limit is one for sessions and pull requests together; watching one again is not a new one. */
  private async assertRoom(
    context: BotToolCallContext,
    ref: { githubRepoId: string; number: number },
  ): Promise<void> {
    const existing = await this.subscriptions.findForBot(
      context.organizationId,
      context.botId,
      BOT_SUBSCRIPTIONS_PER_BOT,
    );
    const already = existing.some(
      (subscription) =>
        subscription.pullRequest?.githubRepoId === ref.githubRepoId &&
        subscription.pullRequest.number === ref.number,
    );
    if (!already && existing.length >= BOT_SUBSCRIPTIONS_PER_BOT) {
      throw new BotToolRefusal(
        promptText('github/tools-pull-request-watch.assert-room', {
          subscriptionsPerBot: String(BOT_SUBSCRIPTIONS_PER_BOT),
        }),
      );
    }
  }

  /**
   * The repository among those the owner's usable installations cover. One
   * installation GitHub could not list is skipped, and said only if no other
   * covers the repository.
   */
  private async findRepository(
    owner: AccessScope,
    handle: RepositoryHandle,
  ): Promise<{ installationId: string; repository: RepositoryView }> {
    const installations = await this.queries.execute<
      FindInstallationsQuery,
      GithubInstallationEntity[]
    >(new FindInstallationsQuery({ scope: owner }));
    const usable = installations.filter((installation) => installation.isUsable);
    if (usable.length === 0) {
      throw new BotToolRefusal(promptText('github/tools-pull-request-watch.github-not-connected'));
    }
    let unlisted = 0;
    for (const installation of usable) {
      let listing: GithubListRead<RepositoryView>;
      try {
        listing = await this.queries.execute<
          ListInstallationRepositoriesQuery,
          GithubListRead<RepositoryView>
        >(new ListInstallationRepositoriesQuery({ scope: owner, installationId: installation.id }));
      } catch {
        unlisted += 1;
        continue;
      }
      const repository = listing.items.find((candidate) => matches(candidate, handle));
      if (repository) return { installationId: installation.id, repository };
    }
    const why = unlisted
      ? ` ${promptText('github/tools-pull-request-watch.installations-unlisted', { unlisted: String(unlisted), suffix: unlisted === 1 ? '' : 's' })}`
      : '';
    throw new BotToolRefusal(
      promptText('github/tools-pull-request-watch.repository-not-readable', {
        handle: String(handle),
        why,
      }),
    );
  }
}

function matches(repository: RepositoryView, handle: RepositoryHandle): boolean {
  return typeof handle === 'number'
    ? repository.githubRepoId === handle
    : repository.fullName.toLowerCase() === handle.toLowerCase();
}

function namesRepository(
  pull: { githubRepoId: string; repository: string },
  handle: RepositoryHandle,
): boolean {
  return typeof handle === 'number'
    ? pull.githubRepoId === String(handle)
    : pull.repository.toLowerCase() === handle.toLowerCase();
}
