import { testId } from '../../../../../__tests__/ids.spec-support';
/**
 * The tools a bot follows pull requests with: a watch is stored only for a
 * repository the owner's usable installations let them read, read as the owner,
 * for an open pull request, with the turn, scopes and zone that asked; the
 * per-bot limit is shared with sessions; and unwatch touches only the bot's own
 * subscription. The upsert and its unique index are the integration suite's.
 */

import { emptyScope } from '@oppenheimer/backend-authz';
import { queryBusFake } from '../../../../../__tests__/nest-fakes.spec-support';
import {
  listed,
  repositoryAccessFake,
} from '../../../../../github/__tests__/github-ports.spec-support';
import type { GithubInstallationEntity } from '../../../../../github/domain/github-installation.entity';
import { FindInstallationsQuery } from '../../../../../github/queries/find-installations/find-installations.query';
import { ListInstallationRepositoriesQuery } from '../../../../../github/queries/list-installation-repositories/list-installation-repositories.query';
import { FindPullRequestQuery } from '../../../../../pull-requests/queries/find-pull-request/find-pull-request.query';
import { CALL_CLOCK } from '../../../../__tests__/call-clock.spec-support';
import type { BotApprovalRequesterPort } from '../../../../application/approvals/bot-approval-requester.port';
import type { BotToolContext } from '../../../../application/tools/bot-tool.factory';
import { NO_PERMISSIONS } from '../../../../domain/approvals/bot-tool-permission.policy';
import { BotTurnBudget } from '../../../../domain/turns/bot-turn-budget.policy';
import { botSubscriptionRepositoryFake } from '../../__tests__/work-ports.spec-support';
import type { BotSubscriptionRepositoryPort } from '../../database/bot-subscription.repository.port';
import { BotSubscriptionEntity } from '../../domain/subscriptions/bot-subscription.entity';
import { BOT_SUBSCRIPTIONS_PER_BOT } from '../../domain/subscriptions/bot-subscription.policy';
import { BotPullRequestWatchResolver } from '../github/bot-pull-request-watch.resolver';
import { BotPullRequestWatchToolsFactory } from '../github/bot-pull-request-watch-tools.factory';
import { BotRepositoryLookupResolver } from '../github/bot-repository-lookup.resolver';

const owner = emptyScope(testId('owner-1'), testId('org-1'));
const INSTALLATION = '11111111-1111-4111-8111-111111111111';
const REPO = { githubRepoId: 821374923, fullName: 'acme-labs/app' };

function setup(
  options: {
    repositories?: { githubRepoId: number; fullName: string }[];
    usable?: boolean;
    state?: 'open' | 'merged' | 'closed';
    following?: BotSubscriptionEntity[];
    /** The bot follows as many as it may: the write finds no room. */
    full?: boolean;
    /** The listing ended before its last repository. */
    stoppedShort?: boolean;
  } = {},
) {
  const subscriptions = {
    subscribe: vi.fn<BotSubscriptionRepositoryPort['subscribe']>(async (subscription) =>
      options.full ? 'full' : subscription,
    ),
    findForBot: vi.fn<BotSubscriptionRepositoryPort['findForBot']>(
      async () => options.following ?? [],
    ),
    unsubscribePullRequest: vi.fn<BotSubscriptionRepositoryPort['unsubscribePullRequest']>(
      async () => true,
    ),
  };
  const queries = {
    execute: vi.fn(async (query: unknown) => {
      if (query instanceof FindInstallationsQuery) {
        return [{ id: INSTALLATION, isUsable: options.usable ?? true } as GithubInstallationEntity];
      }
      if (query instanceof ListInstallationRepositoriesQuery)
        return listed(options.repositories ?? [REPO], options.stoppedShort);
      if (query instanceof FindPullRequestQuery) {
        return { number: 128, installationId: INSTALLATION, state: options.state ?? 'open' };
      }
      throw new Error('unexpected query');
    }),
  };
  const factory = new BotPullRequestWatchToolsFactory(
    new BotPullRequestWatchResolver(
      botSubscriptionRepositoryFake(subscriptions),
      queryBusFake(queries.execute),
      new BotRepositoryLookupResolver(
        queryBusFake(queries.execute),
        repositoryAccessFake({ repositoryOf: async () => ({ ...REPO, archived: false }) as never }),
      ),
    ),
  );
  const context: BotToolContext = {
    owner,
    organizationId: testId('org-1'),
    botId: testId('bot-1'),
    conversationId: 'bot-1',
    turnId: 'turn-1',
    homeHostId: null,
    timeZone: 'Europe/Madrid',
    permission: 'auto',
    permissions: NO_PERMISSIONS,
    approvals: { request: vi.fn<BotApprovalRequesterPort['request']>() },
    budget: new BotTurnBudget(),
    clock: CALL_CLOCK,
    credentialScopes: ['pulls:read'],
  };
  const call = (name: string, input: unknown) => {
    const definition = factory.definitions().find((candidate) => candidate.name === name);
    if (!definition) throw new Error(`no tool ${name}`);
    return definition.bind(context).run(input, { signal: new AbortController().signal });
  };
  return { subscriptions, queries, call, context };
}

function followed(number: number, githubRepoId = '821374923') {
  return BotSubscriptionEntity.subscribeToPullRequest({
    organizationId: testId('org-1'),
    botId: testId('bot-1'),
    pullRequest: { githubRepoId, repository: 'acme-labs/app', number },
    originTurnId: 'turn-0',
    purpose: null,
    credentialScopes: null,
    timeZone: null,
  });
}

describe('BotPullRequestWatchToolsFactory', () => {
  it('follows an open pull request of a repository the owner can read, named by owner/name, for the turn that asked', async () => {
    const { subscriptions, queries, call } = setup();
    const result = await call('watch_pull_request', {
      repository: 'Acme-Labs/App',
      number: 128,
      purpose: 'land the login fix',
    });
    // Every read is the owner's: the installations, their repositories and the pull request.
    for (const [query] of queries.execute.mock.calls) {
      expect(query).toMatchObject({ scope: owner });
    }
    expect(queries.execute.mock.calls[2][0]).toMatchObject({
      address: { installationId: INSTALLATION, githubRepoId: REPO.githubRepoId, number: 128 },
    });
    expect(subscriptions.subscribe.mock.calls[0][0]).toMatchObject({
      resourceKind: 'pull_request',
      resourceId: null,
      pullRequest: { githubRepoId: '821374923', repository: 'acme-labs/app', number: 128 },
      originTurnId: 'turn-1',
      purpose: 'land the login fix',
      credentialScopes: ['pulls:read'],
      timeZone: 'Europe/Madrid',
    });
    expect(result.isError).not.toBe(true);
    expect(result.content).toContain('You follow pull request #128 of acme-labs/app');
  });

  it('takes the repository by its id too', async () => {
    const { subscriptions, call } = setup();
    await call('watch_pull_request', { repository: REPO.githubRepoId, number: 128 });
    expect(subscriptions.subscribe).toHaveBeenCalledOnce();
  });

  // Regression: a bot following a repository its owner cannot read would hear
  // about work in it, metadata or not.
  it('refuses a repository no usable installation lets the owner read, and stores nothing', async () => {
    const { subscriptions, call } = setup({
      repositories: [{ githubRepoId: 1, fullName: 'acme-labs/other' }],
    });
    const result = await call('watch_pull_request', { repository: 'acme-labs/app', number: 128 });
    expect(result.isError).toBe(true);
    expect(result.content).toContain('list_repositories');
    expect(subscriptions.subscribe).not.toHaveBeenCalled();

    const suspended = setup({ usable: false });
    expect(
      (await suspended.call('watch_pull_request', { repository: 'acme-labs/app', number: 128 }))
        .isError,
    ).toBe(true);
    expect(suspended.subscriptions.subscribe).not.toHaveBeenCalled();
  });

  // Regression: past the most repositories one read takes, the bot was told the
  // repository was not one its owner can read.
  it('follows a repository past a cut-short listing by its id, and by name says it may still exist', async () => {
    const listedBefore = { githubRepoId: 1, fullName: 'acme-labs/web' };
    const past = { repositories: [listedBefore], stoppedShort: true };
    const byId = setup(past);
    await byId.call('watch_pull_request', { repository: REPO.githubRepoId, number: 128 });
    expect(byId.subscriptions.subscribe).toHaveBeenCalledOnce();

    const byName = setup(past);
    const result = await byName.call('watch_pull_request', {
      repository: 'acme-labs/app',
      number: 128,
    });
    expect(result.isError).toBe(true);
    expect(result.content).toContain('it may still be there');
    expect(result.content).toContain('github_repo_id');
    expect(byName.subscriptions.subscribe).not.toHaveBeenCalled();
  });

  it('refuses a pull request that is already merged or closed', async () => {
    const { subscriptions, call } = setup({ state: 'merged' });
    const result = await call('watch_pull_request', { repository: 'acme-labs/app', number: 128 });
    expect(result.isError).toBe(true);
    expect(subscriptions.subscribe).not.toHaveBeenCalled();
  });

  // The repository counts sessions and pull requests together, and takes one watched already.
  it('hands the write the per-bot limit, and says so when there is no room', async () => {
    const { subscriptions, call } = setup({ full: true });
    const result = await call('watch_pull_request', { repository: 'acme-labs/app', number: 128 });
    expect(result.isError).toBe(true);
    expect(result.content).toContain(String(BOT_SUBSCRIPTIONS_PER_BOT));
    expect(subscriptions.subscribe).toHaveBeenCalledWith(
      expect.any(BotSubscriptionEntity),
      BOT_SUBSCRIPTIONS_PER_BOT,
    );
  });

  it('unwatches only a pull request the bot follows, named as it watched it', async () => {
    const { subscriptions, call } = setup({ following: [followed(128)] });
    expect(
      (await call('unwatch_pull_request', { repository: 821374923, number: 128 })).content,
    ).toBe('You no longer follow pull request #128 of 821374923.');
    expect(subscriptions.unsubscribePullRequest).toHaveBeenCalledWith('org-1', 'bot-1', {
      githubRepoId: '821374923',
      repository: 'acme-labs/app',
      number: 128,
    });
    subscriptions.unsubscribePullRequest.mockClear();
    expect(
      (await call('unwatch_pull_request', { repository: 'acme-labs/app', number: 7 })).content,
    ).toBe('You were not following pull request #7 of acme-labs/app.');
    expect(subscriptions.unsubscribePullRequest).not.toHaveBeenCalled();
  });
});
