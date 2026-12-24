import { emptyScope } from '@oppenheimer/backend-authz';
import { queryBusFake } from '../../../__tests__/nest-fakes.spec-support';
import { workspaceLookupFake } from '../../../organizations/__tests__/organizations-ports.spec-support';
import { botOf } from '../../__tests__/bot-entities.spec-support';
import { botOwnerScopeResolverFake } from '../../__tests__/bots-chat-collaborators.spec-support';
import 'reflect-metadata';
import { describe, expect, it, vi } from 'vitest';
import { botPageOf } from '../../../bots/__tests__/bot-page.spec-support';
import { BOTS_READ_MAX } from '../../../bots/domain/bot-list.policy';
import type { FindBotsQuery } from '../../../bots/queries/find-bots/find-bots.query';
import { listed } from '../../../github/__tests__/github-ports.spec-support';
import { ListInstallationRepositoriesQuery } from '../../../github/queries/list-installation-repositories/list-installation-repositories.query';
import type { ListInstallationRepositoriesQueryHandler } from '../../../github/queries/list-installation-repositories/list-installation-repositories.query-handler';
import { BotGithubAskResolver, type GithubAskOwner } from '../github/bot-github-ask.resolver';

const owner: GithubAskOwner = {
  userId: 'owner-1',
  scope: emptyScope('owner-1', 'org-1'),
  login: 'octocat',
};

/** The owner's bots: a thousand before the one asked, and one of someone else's of its name. */
const bots = [
  ...Array.from({ length: BOTS_READ_MAX }, (_, at) =>
    botOf({ id: `filler-${at}`, name: `Filler ${at}` }),
  ),
  botOf({ id: 'feynman', name: 'Feynman' }),
  botOf({ id: 'theirs', name: 'Feynman', createdByUserId: 'someone-else' }),
];

function resolver() {
  const queryBus = queryBusFake(vi.fn(async (query: FindBotsQuery) => botPageOf(bots, query)));
  return new BotGithubAskResolver(workspaceLookupFake(), botOwnerScopeResolverFake(), queryBus);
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
    );

    expect(await asks.installationCovering(owner.scope, 3)).toBe('inst-2');
    expect(await asks.installationCovering(owner.scope, 4)).toBeNull();
  });
});
