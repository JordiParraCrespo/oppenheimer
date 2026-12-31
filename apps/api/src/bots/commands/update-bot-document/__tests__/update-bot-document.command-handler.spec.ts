import type { AccessScope } from '@oppenheimer/backend-authz';
import { newId } from '@oppenheimer/backend-ddd';
import type { OrganizationId, UserId } from '@oppenheimer/shared';
import { Some } from 'oxide.ts';
import { testId } from '../../../../__tests__/ids.spec-support';
import { CLOCK, NOW } from '../../../__tests__/bot-clock.spec-support';
import {
  botDocumentRepositoryFake,
  botRepositoryFake,
} from '../../../__tests__/bots-ports.spec-support';
import { BotLookupResolver } from '../../../application/bot-lookup.resolver';
import { BotHomeDocumentPolicy } from '../../../application/home/bot-home-document.policy';
import type { BotHomeFilesPort } from '../../../application/home/bot-home-files.port';
import type { BotRepositoryPort } from '../../../database/bot.repository.port';
import type { BotDocumentRepositoryPort } from '../../../database/bot-document.repository.port';
import { BotEntity } from '../../../domain/bot.entity';
import { BotDocumentEntity } from '../../../domain/documents/bot-document.entity';
import { UpdateBotDocumentCommand } from '../update-bot-document.command';
import { UpdateBotDocumentCommandHandler } from '../update-bot-document.command-handler';

/**
 * Saving a document from Settings: a stale save is refused with the current
 * revision, an unchanged one writes nothing, and a writer that loses the
 * conditional write is told so. The conditional write itself is the
 * integration spec's.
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

function setup(onHost?: Awaited<ReturnType<BotHomeFilesPort['write']>>) {
  const bot = BotEntity.createNew({
    organizationId,
    createdByUserId: userId,
    name: 'Ana',
    description: '',
    avatarColor: 'mint',
    groupId: null,
    homeHostId: onHost ? testId('host-1') : null,
    provider: 'anthropic',
  });
  if (onHost) bot.edit({ runtime: 'host' }, NOW);
  const document = BotDocumentEntity.create({
    id: `${bot.id}:instructions`,
    props: {
      organizationId,
      botId: bot.id,
      name: 'instructions',
      content: 'v2',
      revision: 2,
      updatedBy: 'user',
      updatedByUserId: userId,
    },
  });
  const bots = {
    findOneById: vi.fn<BotRepositoryPort['findOneById']>(async () => Some(bot)),
  } satisfies Pick<BotRepositoryPort, 'findOneById'>;
  const documents = {
    findOne: vi.fn<BotDocumentRepositoryPort['findOne']>(async () => Some(document)),
    save: vi.fn<BotDocumentRepositoryPort['save']>(async () => 'saved'),
  } satisfies Pick<BotDocumentRepositoryPort, 'findOne' | 'save'>;
  const homes = {
    write: vi.fn<BotHomeFilesPort['write']>(async () => onHost ?? { kind: 'written' }),
    look: vi.fn<BotHomeFilesPort['look']>(),
    read: vi.fn<BotHomeFilesPort['read']>(),
  } satisfies BotHomeFilesPort;
  const handler = new UpdateBotDocumentCommandHandler(
    new BotLookupResolver(botRepositoryFake(bots)),
    botDocumentRepositoryFake(documents),
    new BotHomeDocumentPolicy(homes),
    CLOCK,
  );
  const save = (name: string, content: string, baseRevision: number) =>
    handler.execute(
      new UpdateBotDocumentCommand({
        scope,
        botId: bot.id,
        name,
        input: { content, baseRevision },
      }),
    );
  return { bot, document, documents, homes, save };
}

describe('UpdateBotDocumentCommandHandler', () => {
  it('saves the next revision as the caller', async () => {
    const { document, documents, save } = setup();
    await save('instructions', 'v3', 2);
    expect(documents.save).toHaveBeenCalledWith(document);
    expect(document.pendingRevision).toMatchObject({
      revision: 3,
      authorUserId: userId,
      createdAt: NOW,
    });
  });

  it('refuses a save over an older revision with BOTS_006 and the current one, and writes nothing', async () => {
    const { documents, save } = setup();
    await expect(save('instructions', 'v3', 1)).rejects.toMatchObject({
      code: 'BOTS_006',
      extensions: { revision: 2 },
    });
    expect(documents.save).not.toHaveBeenCalled();
  });

  it('writes nothing for a save of what is already stored', async () => {
    const { documents, save } = setup();
    await save('instructions', 'v2', 2);
    expect(documents.save).not.toHaveBeenCalled();
  });

  it('answers BOTS_006 when another save landed between the read and the write', async () => {
    const { documents, save } = setup();
    documents.save.mockResolvedValueOnce('conflict');
    await expect(save('instructions', 'v3', 2)).rejects.toMatchObject({ code: 'BOTS_006' });
  });

  it('refuses a document name that is not soul or instructions with BOTS_005', async () => {
    const { documents, save } = setup();
    await expect(save('readme', 'v3', 2)).rejects.toMatchObject({ code: 'BOTS_005' });
    expect(documents.findOne).not.toHaveBeenCalled();
  });

  it('writes a bot’s document into its home on its host first, then saves it', async () => {
    const { bot, documents, homes, save } = setup({ kind: 'written' });
    await save('instructions', 'v3', 2);
    expect(homes.write).toHaveBeenCalledWith(
      'host-1',
      expect.objectContaining({
        home: bot.id,
        bot: bot.id,
        file: 'INSTRUCTIONS.md',
        content: 'v3',
        base: 'v2',
      }),
    );
    expect(documents.save).toHaveBeenCalled();
  });

  it('refuses with BOTS_054 and saves nothing when the bot’s host cannot take the change', async () => {
    const { documents, save } = setup({ kind: 'host_offline' });
    await expect(save('instructions', 'v3', 2)).rejects.toMatchObject({ code: 'BOTS_054' });
    expect(documents.save).not.toHaveBeenCalled();
  });

  it('refuses with BOTS_006 and saves nothing when the bot changed the file on its host since it was loaded', async () => {
    const { documents, save } = setup({ kind: 'changed' });
    await expect(save('instructions', 'v3', 2)).rejects.toMatchObject({ code: 'BOTS_006' });
    expect(documents.save).not.toHaveBeenCalled();
  });

  it('saves a change for a home not laid out yet, which its first turn seeds', async () => {
    const { documents, save } = setup({ kind: 'no_home' });
    await save('instructions', 'v3', 2);
    expect(documents.save).toHaveBeenCalled();
  });

  it('asks no host for a bot that works in Oppenheimer', async () => {
    const { homes, save } = setup();
    await save('instructions', 'v3', 2);
    expect(homes.write).not.toHaveBeenCalled();
  });
});
