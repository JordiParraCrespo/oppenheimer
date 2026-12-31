import type { AccessScope } from '@oppenheimer/backend-authz';
import { newId } from '@oppenheimer/backend-ddd';
import { BOT_MEMORY_FACTS_MAX, type OrganizationId, type UserId } from '@oppenheimer/shared';
import { Some } from 'oxide.ts';
import {
  botMemoryFactRepositoryFake,
  botRepositoryFake,
} from '../../../__tests__/bots-ports.spec-support';
import { BotLookupResolver } from '../../../application/bot-lookup.resolver';
import type { BotRepositoryPort } from '../../../database/bot.repository.port';
import type { BotMemoryFactRepositoryPort } from '../../../database/bot-memory-fact.repository.port';
import { BotEntity } from '../../../domain/bot.entity';
import { CreateBotMemoryFactCommand } from '../create-bot-memory-fact.command';
import { CreateBotMemoryFactCommandHandler } from '../create-bot-memory-fact.command-handler';

/**
 * A fact by hand, under the per-bot cap, or saved by the bot, which makes
 * room in a full memory; the counted-under-lock insert and the oldest log
 * fact it drops are the integration spec's.
 */
const userId = newId<UserId>();
const scope: AccessScope = {
  userId,
  organizationId: newId(),
  teamIds: [],
  grants: new Map(),
  bypass: false,
};

function setup() {
  const bot = BotEntity.createNew({
    organizationId: scope.organizationId as OrganizationId,
    createdByUserId: userId,
    name: 'Ana',
    description: '',
    avatarColor: 'mint',
    groupId: null,
    homeHostId: null,
    provider: 'anthropic',
  });
  const bots = {
    findOneById: vi.fn<BotRepositoryPort['findOneById']>(async () => Some(bot)),
  } satisfies Pick<BotRepositoryPort, 'findOneById'>;
  const memory = {
    insert: vi.fn<BotMemoryFactRepositoryPort['insert']>(async () => 'inserted'),
  } satisfies Pick<BotMemoryFactRepositoryPort, 'insert'>;
  const handler = new CreateBotMemoryFactCommandHandler(
    new BotLookupResolver(botRepositoryFake(bots)),
    botMemoryFactRepositoryFake(memory),
  );
  const add = (content: string, author?: 'bot') =>
    handler.execute(new CreateBotMemoryFactCommand({ scope, botId: bot.id, content, author }));
  return { bot, memory, add };
}

describe('CreateBotMemoryFactCommandHandler', () => {
  it('adds the fact as the caller’s, under the per-bot cap', async () => {
    const { bot, memory, add } = setup();
    await add('  Releases go out on Thursdays. ');
    const [fact, max, makeRoom] = memory.insert.mock.calls[0];
    expect(fact).toMatchObject({
      botId: bot.id,
      content: 'Releases go out on Thursdays.',
      source: 'user',
    });
    expect(max).toBe(BOT_MEMORY_FACTS_MAX);
    expect(makeRoom).toBe(false);
  });

  // What breaks this: what the bot learned recorded as the person's words,
  // or a bot that saves as it goes refused once its memory is full.
  it('keeps a fact the bot saved as the bot’s, making room when its memory is full', async () => {
    const { memory, add } = setup();
    await add('Staging is devbox.', 'bot');
    const [fact, , makeRoom] = memory.insert.mock.calls[0];
    expect(fact).toMatchObject({ source: 'bot' });
    expect(makeRoom).toBe(true);
  });

  it('answers BOTS_009 when the bot keeps as many facts as it may', async () => {
    const { memory, add } = setup();
    memory.insert.mockResolvedValueOnce('full');
    await expect(add('One more')).rejects.toMatchObject({ code: 'BOTS_009' });
  });
});
