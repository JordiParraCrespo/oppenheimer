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
import { BotGithubAskResolver, type GithubAskOwner } from '../bot-github-ask.resolver';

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
