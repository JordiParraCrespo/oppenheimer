import { emptyScope } from '@oppenheimer/backend-authz';
import { None, Some } from 'oxide.ts';
import { testId } from '../../../../__tests__/ids.spec-support';
import { storedBot } from '../../../../bots/__tests__/stored-bot.spec-support';
import type { BotLookupPort } from '../../../../bots/application/bot-lookup.port';
import {
  botMessageRepositoryFake,
  botTurnRepositoryFake,
} from '../../../__tests__/bot-chat-ports.spec-support';
import { botSuggestionResolverFake } from '../../../__tests__/bots-chat-collaborators.spec-support';
import type { BotSuggestionResolver } from '../../../application/messages/bot-suggestion.resolver';
import type { BotMessageRepositoryPort } from '../../../database/bot-message.repository.port';
import type { BotTurnRepositoryPort } from '../../../database/bot-turn.repository.port';
import { BotMessageEntity } from '../../../domain/messages/bot-message.entity';
import type { SuggestionMessage } from '../../../domain/messages/bot-suggestion.policy';
import { BotTurnEntity } from '../../../domain/turns/bot-turn.entity';
import { FindBotSuggestionQuery } from '../find-bot-suggestion.query';
import { FindBotSuggestionQueryHandler } from '../find-bot-suggestion.query-handler';

/**
 * When the composer gets a suggestion at all: never while a turn runs or
 * before the bot answered, and always from the console chat's own
 * conversation, never a channel's. The model, the cache and the spend are
 * `BotSuggestionResolver`'s spec.
 */
const scope = emptyScope(testId('owner-1'), testId('org-1'));
const answered: SuggestionMessage[] = [
  { id: 'm-1', role: 'user', content: 'run the tests' },
  { id: 'm-2', role: 'assistant', content: 'All green. Open the pull request?' },
];

function stored({ id, role, content }: SuggestionMessage): BotMessageEntity {
  return BotMessageEntity.create({
    id,
    props: {
      organizationId: testId('org-1'),
      botId: testId('bot-1'),
      turnId: 'turn-1',
      role,
      content,
      steps: [],
      position: 0,
    },
  });
}

function setup(options: { recent?: SuggestionMessage[]; running?: boolean } = {}) {
  const recent = (options.recent ?? answered).map(stored);
  const bot = storedBot();
  const running = BotTurnEntity.queue({
    organizationId: testId('org-1'),
    botId: testId('bot-1'),
    requestedByUserId: testId('owner-1'),
    provider: 'anthropic',
    model: 'claude-sonnet-5-5',
    effort: null,
  });
  const lookup = {
    bot: vi.fn(async () => bot),
  } satisfies BotLookupPort;
  const turns = {
    findRunningIn: vi.fn(async () => (options.running ? Some(running) : None)),
  } satisfies Pick<BotTurnRepositoryPort, 'findRunningIn'>;
  const messages = {
    findConversation: vi.fn(async () => recent),
  } satisfies Pick<BotMessageRepositoryPort, 'findConversation'>;
  const suggestions = {
    suggest: vi.fn(async () => 'yes, open the pull request'),
  } satisfies Pick<BotSuggestionResolver, 'suggest'>;
  const handler = new FindBotSuggestionQueryHandler(
    lookup,
    botTurnRepositoryFake(turns),
    botMessageRepositoryFake(messages),
    botSuggestionResolverFake(suggestions),
  );
  const run = () => handler.execute(new FindBotSuggestionQuery(scope, testId('bot-1')));
  return { run, messages, suggestions, bot, recent };
}

describe('FindBotSuggestionQueryHandler', () => {
  it('suggests an answer to the bot’s last message in the console chat', async () => {
    const { run, messages, suggestions, bot, recent } = setup();
    await expect(run()).resolves.toBe('yes, open the pull request');
    expect(messages.findConversation).toHaveBeenCalledWith(scope, 'bot-1', expect.any(Number));
    expect(suggestions.suggest).toHaveBeenCalledWith(bot, recent, recent[1]);
  });

  it('suggests nothing, and asks for none, while a turn runs', async () => {
    const { run, suggestions } = setup({ running: true });
    await expect(run()).resolves.toBeNull();
    expect(suggestions.suggest).not.toHaveBeenCalled();
  });

  it('suggests nothing, and asks for none, before the bot has answered', async () => {
    const { run, suggestions } = setup({
      recent: [
        { id: 'm-1', role: 'assistant', content: 'Hi.' },
        { id: 'm-2', role: 'user', content: 'deploy it' },
      ],
    });
    await expect(run()).resolves.toBeNull();
    expect(suggestions.suggest).not.toHaveBeenCalled();
  });
});
