import { randomUUID } from 'node:crypto';
import type { AccessScope } from '@oppenheimer/backend-authz';
import { AppError } from '@oppenheimer/backend-core';
import { newId } from '@oppenheimer/backend-ddd';
import { botSoulFor, type OrganizationId, type UserId } from '@oppenheimer/shared';
import { None, Some } from 'oxide.ts';
import type { HostAccessPort } from '../../../../hosts/application/access/host-access.port';
import { HostErrors } from '../../../../hosts/domain/hosts.errors';
import { CLOCK, NOW } from '../../../__tests__/bot-clock.spec-support';
import {
  botDocumentRepositoryFake,
  botRepositoryFake,
  botSkillRepositoryFake,
} from '../../../__tests__/bots-ports.spec-support';
import type { BotRepositoryPort } from '../../../database/bot.repository.port';
import { BotEntity } from '../../../domain/bot.entity';
import { userActor } from '../../../domain/bot.types';
import { BotDocumentEntity } from '../../../domain/documents/bot-document.entity';
import { BotSkillEntity } from '../../../domain/skills/bot-skill.entity';
import { DuplicateBotCommand } from '../duplicate-bot.command';
import { DuplicateBotCommandHandler } from '../duplicate-bot.command-handler';

/**
 * A duplicate is the source as it is set up and nothing it has lived: a numbered
 * name, the next colour, the same engine, level, host, group and sections, its
 * documents and skills, placed after it. A source the caller cannot see is not
 * found and nothing is written. The single write is the integration spec's.
 */
const userId = newId<UserId>();
const organizationId = newId<OrganizationId>();
const scope: AccessScope = {
  userId,
  organizationId,
  teamIds: [],
  grants: new Map(),
  bypass: false,
};

function sourceBot(): BotEntity {
  const bot = BotEntity.createNew({
    organizationId,
    createdByUserId: newId(),
    name: 'Feynman',
    description: 'Reviews pull requests',
    avatarColor: 'mint',
    groupId: randomUUID(),
    homeHostId: newId(),
    provider: 'anthropic',
    permission: 'full',
    sections: ['plan'],
  });
  bot.placed(3);
  bot.edit({ learnAutomatically: false, urgentNoticesTo: 'telegram' }, NOW);
  return bot;
}

function setup(source: BotEntity | undefined, soul: string, hostUsable = true) {
  const documents = source
    ? BotDocumentEntity.firstOf(source, userActor(userId), { soul, instructions: 'Be brief.' }, NOW)
    : [];
  const skill = source
    ? BotSkillEntity.createNew({
        organizationId,
        botId: source.id,
        name: 'triage',
        description: 'Sort the inbox',
        body: 'Read, label, archive.',
        modelInvocable: false,
        actor: userActor(userId),
      })
    : undefined;
  const bots = {
    findOneById: vi.fn(async () => (source ? Some(source) : None)),
    namesIn: vi.fn(async () => ['Feynman', 'Curie']),
    insert: vi.fn<BotRepositoryPort['insert']>(async () => 'saved'),
  };
  const docs = { findAll: vi.fn(async () => documents) };
  const skills = { findAll: vi.fn(async () => (skill ? [skill] : [])) };
  const hosts = {
    assertUsable: vi.fn<HostAccessPort['assertUsable']>(async () => {
      if (!hostUsable) throw new AppError(HostErrors.NOT_FOUND);
      return { probedTools: null };
    }),
  } satisfies HostAccessPort;
  const handler = new DuplicateBotCommandHandler(
    botRepositoryFake(bots),
    botDocumentRepositoryFake(docs),
    botSkillRepositoryFake(skills),
    hosts,
    CLOCK,
  );
  const written = () => {
    const [bot, documents, options] = bots.insert.mock.calls[0];
    return { bot, documents, skills: options?.skills ?? [], options };
  };
  return { handler, bots, hosts, written, skill };
}

describe('DuplicateBotCommandHandler', () => {
  it('copies how the bot is set up under a numbered name, right after it', async () => {
    const source = sourceBot();
    const { handler, written, hosts } = setup(source, 'You review code.');

    const id = await handler.execute(new DuplicateBotCommand({ scope, botId: source.id }));

    const { bot } = written();
    expect(bot.id).toBe(id);
    expect(bot.id).not.toBe(source.id);
    expect(bot.name).toBe('Feynman 2');
    expect(bot.avatarColor).not.toBe(source.avatarColor);
    expect(bot).toMatchObject({
      description: 'Reviews pull requests',
      groupId: source.groupId,
      homeHostId: source.homeHostId,
      provider: source.provider,
      model: source.model,
      permission: 'full',
      learnAutomatically: false,
      sections: ['plan'],
      createdByUserId: userId,
    });
    expect(bot.placement).toBe(4);
    expect(hosts.assertUsable).toHaveBeenCalledWith(scope, source.homeHostId);
  });

  it('starts with no home host once the source’s is no longer the caller’s to use', async () => {
    const source = sourceBot();
    const { handler, written } = setup(source, 'You review code.', false);

    await handler.execute(new DuplicateBotCommand({ scope, botId: source.id }));

    expect(written().bot.homeHostId).toBeNull();
  });

  it('asks wherever the source asks: its tool decisions and rules are copied in the write', async () => {
    const source = sourceBot();
    const { handler, written } = setup(source, 'You review code.');

    await handler.execute(new DuplicateBotCommand({ scope, botId: source.id }));

    expect(written().options?.copyOf).toBe(source.id);
  });

  it('leaves where its urgent notices go with the source', async () => {
    const source = sourceBot();
    const { handler, written } = setup(source, 'You review code.');

    await handler.execute(new DuplicateBotCommand({ scope, botId: source.id }));

    expect(written().bot.urgentNoticesTo).toBeNull();
  });

  it('starts its documents at revision 1 with the source’s words, and copies its skills', async () => {
    const source = sourceBot();
    const { handler, written, skill } = setup(source, 'You review code.');

    await handler.execute(new DuplicateBotCommand({ scope, botId: source.id }));

    const { bot, documents, skills } = written();
    expect(documents.map((d) => [d.name, d.content, d.revision, d.botId])).toEqual([
      ['soul', 'You review code.', 1, bot.id],
      ['instructions', 'Be brief.', 1, bot.id],
    ]);
    expect(documents.map((d) => d.pendingRevision?.createdAt)).toEqual([NOW, NOW]);
    expect(skills).toHaveLength(1);
    expect(skills[0]).toMatchObject({
      botId: bot.id,
      name: 'triage',
      body: 'Read, label, archive.',
      modelInvocable: false,
    });
    expect(skills[0].id).not.toBe(skill?.id);
  });

  it('gives an untouched template soul the copy’s own name', async () => {
    const source = sourceBot();
    const { handler, written } = setup(source, botSoulFor('Feynman'));

    await handler.execute(new DuplicateBotCommand({ scope, botId: source.id }));

    expect(written().documents[0].content).toBe(botSoulFor('Feynman 2'));
  });

  it('answers not found when the source is deleted while it is copied', async () => {
    const source = sourceBot();
    const { handler, bots } = setup(source, 'You review code.');
    bots.insert.mockResolvedValueOnce('missing');

    await expect(
      handler.execute(new DuplicateBotCommand({ scope, botId: source.id })),
    ).rejects.toMatchObject({ code: 'BOTS_001' });
  });

  it('answers not found for a bot the caller cannot see, writing nothing', async () => {
    const { handler, bots } = setup(undefined, '');

    await expect(
      handler.execute(new DuplicateBotCommand({ scope, botId: newId() })),
    ).rejects.toMatchObject({ code: 'BOTS_001' });
    expect(bots.insert).not.toHaveBeenCalled();
  });
});
