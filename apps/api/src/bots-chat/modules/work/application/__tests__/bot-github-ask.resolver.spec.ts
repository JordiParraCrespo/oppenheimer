import { emptyScope } from '@oppenheimer/backend-authz';
import { testId } from '../../../../../__tests__/ids.spec-support';
import { queryBusFake } from '../../../../../__tests__/nest-fakes.spec-support';
import { workspaceLookupFake } from '../../../../../organizations/__tests__/organizations-ports.spec-support';
import { botOf } from '../../../../__tests__/bot-entities.spec-support';
import { botOwnerScopeResolverFake } from '../../../../__tests__/bots-chat-collaborators.spec-support';
import { botRepositoryLookupResolverFake } from '../../__tests__/work-collaborators.spec-support';
import 'reflect-metadata';
import { describe, expect, it, vi } from 'vitest';
import { botPageOf } from '../../../../../bots/__tests__/bot-page.spec-support';
import { BOTS_READ_MAX } from '../../../../../bots/domain/bot-list.policy';
import type { FindBotsQuery } from '../../../../../bots/queries/find-bots/find-bots.query';
import {
  listed,
  repositoryAccessFake,
} from '../../../../../github/__tests__/github-ports.spec-support';
import { FindGithubAccountIdQuery } from '../../../../../github/queries/find-github-account-id/find-github-account-id.query';
import { ListInstallationRepositoriesQuery } from '../../../../../github/queries/list-installation-repositories/list-installation-repositories.query';
import type { ListInstallationRepositoriesQueryHandler } from '../../../../../github/queries/list-installation-repositories/list-installation-repositories.query-handler';
import { BotGithubAskResolver, type GithubAskOwner } from '../github/bot-github-ask.resolver';
import { BotRepositoryLookupResolver } from '../github/bot-repository-lookup.resolver';

const owner: GithubAskOwner = {
  userId: testId('owner-1'),
  scope: emptyScope(testId('owner-1'), testId('org-1')),
  githubUserId: '583231',
};

/** The owner's bots: a thousand before the one asked, and one of someone else's of its name. */
const bots = [
  ...Array.from({ length: BOTS_READ_MAX }, (_, at) =>
    botOf({ id: testId(`filler-${at}`), name: `Filler ${at}` }),
  ),
  botOf({ id: testId('feynman'), name: 'Feynman' }),
  botOf({ id: testId('theirs'), name: 'Feynman', createdByUserId: testId('someone-else') }),
];

function resolver() {
  const queryBus = queryBusFake(vi.fn(async (query: FindBotsQuery) => botPageOf(bots, query)));
  return new BotGithubAskResolver(
    workspaceLookupFake(),
    botOwnerScopeResolverFake(),
    queryBus,
    botRepositoryLookupResolverFake(),
  );
}

describe('BotGithubAskResolver.botsAsked', () => {
  // Breaks if the owner's bots are read as a capped list: a bot past its end
  // is never asked, by a mention or by a label.
  it('finds the owner’s bot an ask names past any list, and only theirs', async () => {
    const asks = resolver();
    const byMention = await asks.botsAsked(owner, {
      via: 'mention',
      body: 'cc @oppenheimer feynman, why is CI red?',
    });
    expect(byMention.map((bot) => bot.id)).toEqual(['feynman']);
    const byLabel = await asks.botsAsked(owner, { via: 'label', label: 'bot:Feynman' });
    expect(byLabel.map((bot) => bot.id)).toEqual(['feynman']);
    expect(await asks.botsAsked(owner, { via: 'mention', body: 'no mention here' })).toEqual([]);
  });
});

describe('BotGithubAskResolver.owner', () => {
  // Breaks if the account an ask is compared with is not the workspace owner's.
  it('knows the owner by the GitHub account they connected', async () => {
    const execute = vi.fn(async (_query: unknown) => '583231');
    const asks = new BotGithubAskResolver(
      workspaceLookupFake({ ownerOf: async () => owner.userId }),
      botOwnerScopeResolverFake({
        resolve: async (_organizationId, userId) => (userId === owner.userId ? owner.scope : null),
      }),
      queryBusFake(execute),
      botRepositoryLookupResolverFake(),
    );
    expect(await asks.owner(testId('org-1'))).toEqual(owner);
    const [asked] = execute.mock.calls[0] ?? [];
    expect(asked).toBeInstanceOf(FindGithubAccountIdQuery);
    expect(asked).toMatchObject({ userId: owner.userId });
  });

  it('knows nobody without an owner, or once the owner left the workspace', async () => {
    const execute = vi.fn(async (_query: unknown) => '583231');
    const asks = (userId: GithubAskOwner['userId'] | null, scope: GithubAskOwner['scope'] | null) =>
      new BotGithubAskResolver(
        workspaceLookupFake({ ownerOf: async () => userId }),
        botOwnerScopeResolverFake({ resolve: async () => scope }),
        queryBusFake(execute),
        botRepositoryLookupResolverFake(),
      ).owner(testId('org-1'));
    expect(await asks(null, owner.scope)).toBeNull();
    expect(execute).not.toHaveBeenCalled();
    expect(await asks(owner.userId, null)).toBeNull();
  });
});

describe('BotGithubAskResolver.installationCovering', () => {
  // Breaks if the listing is read in another shape than its query answers: no
  // mention on GitHub would wake a bot.
  it('names the usable installation that covers the repository, or none', async () => {
    const installation = (id: string, isUsable: boolean) => ({ id, isUsable });
    const covers: Record<string, number[]> = { 'inst-1': [1], 'inst-2': [2, 3], suspended: [4] };
    const answers: Pick<ListInstallationRepositoriesQueryHandler, 'execute'> = {
      execute: async ({ installationId }) =>
        listed(
          (covers[installationId] ?? []).map((githubRepoId) => ({
            githubRepoId,
            name: 'api',
            fullName: 'acme/api',
            defaultBranch: 'main',
            private: true,
            archived: false,
            pushedAt: null,
          })),
        ),
    };
    const queryBus = queryBusFake(
      vi.fn(async (query: unknown) =>
        query instanceof ListInstallationRepositoriesQuery
          ? answers.execute(query)
          : [
              installation('inst-1', true),
              installation('inst-2', true),
              installation('suspended', false),
            ],
      ),
    );
    const asks = new BotGithubAskResolver(
      workspaceLookupFake(),
      botOwnerScopeResolverFake(),
      queryBus,
      new BotRepositoryLookupResolver(queryBus, repositoryAccessFake()),
    );

    expect(await asks.installationCovering(owner.scope, 3)).toBe('inst-2');
    expect(await asks.installationCovering(owner.scope, 4)).toBeNull();
  });

  // Regression: a read that failed was taken for "not covered" and the mention
  // was dropped, where throwing has the event delivered again.
  it('throws when an installation could not be read and no other covers the repository', async () => {
    const asks = (find: BotRepositoryLookupResolver['find']) =>
      new BotGithubAskResolver(
        workspaceLookupFake(),
        botOwnerScopeResolverFake(),
        queryBusFake(async () => [{ id: 'inst-1', isUsable: true }]),
        botRepositoryLookupResolverFake({ find }),
      );
    const down = new Error('GitHub is down');
    const repository = { githubRepoId: 3, fullName: 'acme/api', archived: false };

    await expect(
      asks(async () => ({
        found: null,
        failures: [down],
        stoppedShort: false,
      })).installationCovering(owner.scope, 3),
    ).rejects.toBe(down);
    expect(
      await asks(async () => ({
        found: { installationId: 'inst-1', repository: repository as never },
        failures: [down],
        stoppedShort: false,
      })).installationCovering(owner.scope, 3),
    ).toBe('inst-1');
  });
});
