import 'reflect-metadata';
import type { QueryBus } from '@nestjs/cqrs';
import { describe, expect, it, vi } from 'vitest';
import { botPageOf } from '../../../bots/__tests__/bot-page.spec-support';
import { BOTS_READ_MAX } from '../../../bots/domain/bot-list.policy';
import type { FindBotsQuery } from '../../../bots/queries/find-bots/find-bots.query';
import type { WorkspaceLookupPort } from '../../../organizations/application/workspace-lookup.port';
import { BotGithubAskResolver, type GithubAskOwner } from '../bot-github-ask.resolver';
import type { BotOwnerScopeResolver } from '../bot-owner-scope.resolver';

const owner: GithubAskOwner = { userId: 'owner-1', scope: {} as never, login: 'octocat' };

/** The owner's bots: a thousand before the one asked, and one of someone else's of its name. */
const bots = [
  ...Array.from({ length: BOTS_READ_MAX }, (_, at) => ({
    id: `filler-${at}`,
    name: `Filler ${at}`,
    createdByUserId: 'owner-1',
  })),
  { id: 'feynman', name: 'Feynman', createdByUserId: 'owner-1' },
  { id: 'theirs', name: 'Feynman', createdByUserId: 'someone-else' },
];

function resolver() {
  const queryBus = {
    execute: vi.fn(async (query: FindBotsQuery) => botPageOf(bots, query)),
  } as unknown as QueryBus;
  return new BotGithubAskResolver({} as WorkspaceLookupPort, {} as BotOwnerScopeResolver, queryBus);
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
