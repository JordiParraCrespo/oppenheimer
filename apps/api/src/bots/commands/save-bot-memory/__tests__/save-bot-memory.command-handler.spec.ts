import { randomUUID } from 'node:crypto';
import type { AccessScope } from '@oppenheimer/backend-authz';
import { FakeClock, Time } from '@oppenheimer/backend-core';
import { newId } from '@oppenheimer/backend-ddd';
import {
  BOT_MEMORY_FACTS_MAX,
  type OrganizationId,
  type SaveBotMemoryDto,
} from '@oppenheimer/shared';
import { None, Some } from 'oxide.ts';
import {
  botMemoryFactRepositoryFake,
  botRepositoryFake,
} from '../../../__tests__/bots-ports.spec-support';
import { BotLookupResolver } from '../../../application/bot-lookup.resolver';
import type { BotRepositoryPort } from '../../../database/bot.repository.port';
import type { BotMemoryFactRepositoryPort } from '../../../database/bot-memory-fact.repository.port';
import { BotEntity } from '../../../domain/bot.entity';
import { SaveBotMemoryCommand } from '../save-bot-memory.command';
import { SaveBotMemoryCommandHandler } from '../save-bot-memory.command-handler';

/** A save of the memory's document: whose facts it writes, and how each refusal answers. */
const scope: AccessScope = {
  userId: newId(),
  organizationId: newId(),
  teamIds: [],
  grants: new Map(),
  bypass: false,
};
const save: SaveBotMemoryDto = {
  changed: [],
  added: [{ id: randomUUID(), content: 'Always squash merge.', tier: 'log', after: null }],
  removed: [],
};

const SAVED_AT = new Date('2026-12-30T10:00:00.000Z');

function setup() {
  const bot = BotEntity.createNew({
    organizationId: scope.organizationId as OrganizationId,
    createdByUserId: scope.userId,
    name: 'Ana',
    description: '',
    avatarColor: 'mint',
    groupId: null,
    homeHostId: null,
    provider: 'anthropic',
  });
  const findOneById = vi.fn<BotRepositoryPort['findOneById']>(async () => Some(bot));
  const saveTogether = vi.fn<BotMemoryFactRepositoryPort['saveTogether']>(async () => 'saved');
  const handler = new SaveBotMemoryCommandHandler(
    new BotLookupResolver(botRepositoryFake({ findOneById })),
    botMemoryFactRepositoryFake({ saveTogether }),
    new FakeClock(Time.fromDate(SAVED_AT)),
  );
  return {
    bot,
    findOneById,
    saveTogether,
    run: () => handler.execute(new SaveBotMemoryCommand({ scope, botId: bot.id, save })),
  };
}

describe('SaveBotMemoryCommandHandler', () => {
  it('writes the lines as the caller’s, under the per-bot cap', async () => {
    const [{ after, ...line }] = save.added;
    const { bot, saveTogether, run } = setup();
    expect(await run()).toBe(bot.id);
    const [on, ids, max, decide] = saveTogether.mock.calls[0];
    expect(on).toBe(bot);
    expect(ids).toEqual([save.added[0].id]);
    expect(max).toBe(BOT_MEMORY_FACTS_MAX);
    expect(decide([])).toMatchObject({
      added: [
        {
          ...line,
          source: 'user',
          botId: bot.id,
          organizationId: scope.organizationId,
        },
      ],
      places: [{ id: line.id, after }],
    });
  });

  it('answers each refusal with its code, a conflict with the facts in the way', async () => {
    const { saveTogether, run } = setup();
    saveTogether.mockResolvedValueOnce('full');
    await expect(run()).rejects.toMatchObject({ code: 'BOTS_009' });
    const factIds = [randomUUID()];
    saveTogether.mockResolvedValueOnce({ conflicts: factIds });
    await expect(run()).rejects.toMatchObject({ code: 'BOTS_057', extensions: { factIds } });
    saveTogether.mockResolvedValueOnce('missing');
    await expect(run()).rejects.toMatchObject({ code: 'BOTS_001' });
  });

  it('writes nothing to a bot the caller cannot see', async () => {
    const { saveTogether, findOneById, run } = setup();
    findOneById.mockResolvedValueOnce(None);
    await expect(run()).rejects.toMatchObject({ code: 'BOTS_001' });
    expect(saveTogether).not.toHaveBeenCalled();
  });
});
