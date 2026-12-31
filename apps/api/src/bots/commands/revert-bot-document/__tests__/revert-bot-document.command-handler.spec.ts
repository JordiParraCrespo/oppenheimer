import { randomUUID } from 'node:crypto';
import type { AccessScope } from '@oppenheimer/backend-authz';
import { newId } from '@oppenheimer/backend-ddd';
import type { OrganizationId, UserId } from '@oppenheimer/shared';
import { None, Some } from 'oxide.ts';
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
import { RevertBotDocumentCommand } from '../revert-bot-document.command';
import { RevertBotDocumentCommandHandler } from '../revert-bot-document.command-handler';

/** Revert from the revisions list: the old content as a new revision, or a 404 for none. */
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
    id: `${bot.id}:soul`,
    props: {
      organizationId,
      botId: bot.id,
      name: 'soul',
      content: 'v2',
      revision: 2,
      updatedBy: 'user',
      updatedByUserId: userId,
    },
  });
  const documents = {
    findOne: vi.fn<BotDocumentRepositoryPort['findOne']>(async () => Some(document)),
    findRevision: vi.fn<BotDocumentRepositoryPort['findRevision']>(async () =>
      Some({
        id: randomUUID(),
        organizationId,
        botId: bot.id,
        name: 'soul' as const,
        revision: 1,
        content: 'v1',
        author: 'user' as const,
        authorUserId: userId,
        note: '',
        revertedFrom: null,
        createdAt: new Date(),
      }),
    ),
    save: vi.fn<BotDocumentRepositoryPort['save']>(async () => 'saved'),
  } satisfies Pick<BotDocumentRepositoryPort, 'findOne' | 'findRevision' | 'save'>;
  const bots = {
    findOneById: vi.fn<BotRepositoryPort['findOneById']>(async () => Some(bot)),
  } satisfies Pick<BotRepositoryPort, 'findOneById'>;
  const homes = {
    write: vi.fn<BotHomeFilesPort['write']>(async () => onHost ?? { kind: 'written' }),
    look: vi.fn<BotHomeFilesPort['look']>(),
    read: vi.fn<BotHomeFilesPort['read']>(),
  } satisfies BotHomeFilesPort;
  const handler = new RevertBotDocumentCommandHandler(
    new BotLookupResolver(botRepositoryFake(bots)),
    botDocumentRepositoryFake(documents),
    new BotHomeDocumentPolicy(homes),
    CLOCK,
  );
  const revert = (revision: number) =>
    handler.execute(new RevertBotDocumentCommand({ scope, botId: bot.id, name: 'soul', revision }));
  return { document, documents, homes, revert };
}

describe('RevertBotDocumentCommandHandler', () => {
  it('writes the old content as the next revision, marked as a revert', async () => {
    const { document, documents, revert } = setup();
    await revert(1);
    expect(documents.save).toHaveBeenCalledWith(document);
    expect(document.pendingRevision).toMatchObject({
      revision: 3,
      content: 'v1',
      revertedFrom: 1,
      createdAt: NOW,
    });
  });

  // What breaks this: a restore of a bot that works on its host saved only
  // here, then the next backup of its home writes the replaced text back.
  it('writes a restore into the home of a bot that works on its host before saving it', async () => {
    const { documents, homes, revert } = setup({ kind: 'written' });
    await revert(1);
    expect(homes.write).toHaveBeenCalledWith(
      'host-1',
      expect.objectContaining({ file: 'SOUL.md', content: 'v1', base: 'v2' }),
    );
    expect(documents.save).toHaveBeenCalled();
  });

  it('saves nothing when the bot changed the document on its host since', async () => {
    const { documents, revert } = setup({ kind: 'changed' });
    await expect(revert(1)).rejects.toMatchObject({ code: 'BOTS_006' });
    expect(documents.save).not.toHaveBeenCalled();
  });

  it('refuses a revision the document never had with BOTS_007 and writes nothing', async () => {
    const { documents, revert } = setup();
    documents.findRevision.mockResolvedValueOnce(None);
    await expect(revert(9)).rejects.toMatchObject({
      code: 'BOTS_007',
      detail: 'soul has no revision 9',
    });
    expect(documents.findRevision).toHaveBeenCalledWith(scope, expect.any(String), 'soul', 9);
    expect(documents.save).not.toHaveBeenCalled();
  });

  it('says the document is not found, not its revision, when neither is there', async () => {
    const { documents, revert } = setup();
    documents.findOne.mockResolvedValueOnce(None);
    documents.findRevision.mockResolvedValueOnce(None);
    await expect(revert(9)).rejects.toMatchObject({ code: 'BOTS_005' });
    expect(documents.save).not.toHaveBeenCalled();
  });
});
