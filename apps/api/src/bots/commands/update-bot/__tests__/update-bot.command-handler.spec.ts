import { randomUUID } from 'node:crypto';
import type { AccessScope } from '@oppenheimer/backend-authz';
import { None, Some } from 'oxide.ts';
import { expectTypeOf, type Mock } from 'vitest';
import type { HostAccessPort } from '../../../../hosts/application/host-access.port';
import { BotLookupResolver } from '../../../application/bot-lookup.resolver';
import type { BotRepositoryPort } from '../../../database/bot.repository.port';
import type { BotGroupRepositoryPort } from '../../../database/bot-group.repository.port';
import { BotEntity } from '../../../domain/bot.entity';
import { BotGroupEntity } from '../../../domain/bot-group.entity';
import { UpdateBotCommand } from '../update-bot.command';
import { UpdateBotCommandHandler } from '../update-bot.command-handler';

/**
 * Editing a bot: what it names is checked as the caller before the write, and
 * a move says where the bot lands. The renumbering is the integration spec's.
 */
const userId = randomUUID();
const organizationId = randomUUID();
const scope: AccessScope = {
  userId,
  organizationId,
  teamIds: [],
  grants: new Map(),
  bypass: false,
};

/** A repository port whose every method is a `vi.fn` of its own signature. */
type Fake<Port> = { [K in keyof Port]: Mock<Extract<Port[K], (...args: never[]) => unknown>> };

/**
 * Fresh fakes for one test. Only the methods a test passes answer; any other
 * throws, naming the method, so a handler that starts reaching a repository
 * somewhere new fails here instead of reading `undefined`. The return types
 * name every method of the port, so a method added there does not compile
 * here until it is listed.
 */
function botRepositoryFake(answers: Partial<BotRepositoryPort> = {}): Fake<BotRepositoryPort> {
  const unexpected = unexpectedOn<BotRepositoryPort>('BotRepositoryPort');
  return {
    findAll: vi.fn(answers.findAll ?? unexpected('findAll')),
    findPage: vi.fn(answers.findPage ?? unexpected('findPage')),
    findOneById: vi.fn(answers.findOneById ?? unexpected('findOneById')),
    findForTurn: vi.fn(answers.findForTurn ?? unexpected('findForTurn')),
    findForHomeHost: vi.fn(answers.findForHomeHost ?? unexpected('findForHomeHost')),
    findOneByIdempotencyKey: vi.fn(
      answers.findOneByIdempotencyKey ?? unexpected('findOneByIdempotencyKey'),
    ),
    namesIn: vi.fn(answers.namesIn ?? unexpected('namesIn')),
    insert: vi.fn(answers.insert ?? unexpected('insert')),
    save: vi.fn(answers.save ?? unexpected('save')),
    acknowledge: vi.fn(answers.acknowledge ?? unexpected('acknowledge')),
    delete: vi.fn(answers.delete ?? unexpected('delete')),
  };
}

function botGroupRepositoryFake(
  answers: Partial<BotGroupRepositoryPort> = {},
): Fake<BotGroupRepositoryPort> {
  const unexpected = unexpectedOn<BotGroupRepositoryPort>('BotGroupRepositoryPort');
  return {
    findAll: vi.fn(answers.findAll ?? unexpected('findAll')),
    findPage: vi.fn(answers.findPage ?? unexpected('findPage')),
    findOneById: vi.fn(answers.findOneById ?? unexpected('findOneById')),
    insert: vi.fn(answers.insert ?? unexpected('insert')),
    save: vi.fn(answers.save ?? unexpected('save')),
    delete: vi.fn(answers.delete ?? unexpected('delete')),
  };
}

function unexpectedOn<Port>(port: string) {
  return (method: keyof Port & string) => (): never => {
    throw new Error(`${port}.${method} was called, and this test did not expect it`);
  };
}

function setup() {
  const bot = BotEntity.createNew({
    organizationId,
    createdByUserId: userId,
    name: 'Ana',
    description: '',
    avatarColor: 'mint',
    groupId: null,
    homeHostId: null,
    provider: 'anthropic',
  });
  bot.placed(0);
  const bots = botRepositoryFake({
    findOneById: async () => Some(bot),
    save: async () => 'saved',
  });
  const groups = botGroupRepositoryFake({ findOneById: async () => None });
  const hosts = {
    assertUsable: vi.fn<HostAccessPort['assertUsable']>(async () => ({ probedTools: null })),
  } satisfies HostAccessPort;
  const handler = new UpdateBotCommandHandler(new BotLookupResolver(bots), bots, groups, hosts);
  const update = (input: UpdateBotCommand['input']) =>
    handler.execute(new UpdateBotCommand({ scope, botId: bot.id, input }));
  return { bot, bots, groups, hosts, update };
}

describe('UpdateBotCommandHandler', () => {
  it('moves the bot last into a group the workspace has', async () => {
    const { bot, bots, groups, update } = setup();
    const group = BotGroupEntity.createNew({ organizationId, name: 'Ops' });
    groups.findOneById.mockResolvedValueOnce(Some(group));
    await update({ groupId: group.id });
    expect(bots.save).toHaveBeenCalledWith(bot);
    expect(bot).toMatchObject({ groupId: group.id, placement: 'last' });
  });

  it('refuses a group the workspace does not have with BOTS_003 and writes nothing', async () => {
    const { bots, update } = setup();
    await expect(update({ groupId: randomUUID() })).rejects.toMatchObject({ code: 'BOTS_003' });
    expect(bots.save).not.toHaveBeenCalled();
  });

  it('refuses a model Claude Code does not list with BOTS_010 and writes nothing', async () => {
    const { bots, update } = setup();
    await expect(update({ model: 'gpt-5.6-sol' })).rejects.toMatchObject({ code: 'BOTS_010' });
    expect(bots.save).not.toHaveBeenCalled();
  });

  it('checks a new home host as the caller, and clearing one asks nothing', async () => {
    const { bot, hosts, update } = setup();
    const hostId = randomUUID();
    await update({ homeHostId: hostId });
    expect(hosts.assertUsable).toHaveBeenCalledWith(scope, hostId);
    await update({ homeHostId: null });
    expect(hosts.assertUsable).toHaveBeenCalledTimes(1);
    expect(bot.homeHostId).toBeNull();
  });

  it('answers BOTS_001 when the bot was deleted under the write', async () => {
    const { bots, update } = setup();
    bots.save.mockResolvedValueOnce('missing');
    await expect(update({ name: 'Bea' })).rejects.toMatchObject({ code: 'BOTS_001' });
  });

  it('fails loudly when the handler reaches a repository method no test planned for', async () => {
    const { bots, groups, update } = setup();
    bots.findOneById.mockImplementationOnce(() => bots.namesIn(scope).then(() => None));
    await expect(update({ name: 'Bea' })).rejects.toThrow(
      'BotRepositoryPort.namesIn was called, and this test did not expect it',
    );
    expect(() => groups.findAll(scope)).toThrow('BotGroupRepositoryPort.findAll was called');
    expect(bots.save).not.toHaveBeenCalled();
  });

  it('builds over fakes that carry every method of each port, fresh for each test', () => {
    expectTypeOf<keyof Fake<BotRepositoryPort>>().toEqualTypeOf<keyof BotRepositoryPort>();
    expectTypeOf<keyof Fake<BotGroupRepositoryPort>>().toEqualTypeOf<
      keyof BotGroupRepositoryPort
    >();
    expectTypeOf(botRepositoryFake()).toExtend<BotRepositoryPort>();
    expectTypeOf(botGroupRepositoryFake()).toExtend<BotGroupRepositoryPort>();
    expect(setup().bots.save).not.toBe(setup().bots.save);
  });
});
