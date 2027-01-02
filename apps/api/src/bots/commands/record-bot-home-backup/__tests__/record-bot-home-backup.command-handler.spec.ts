import { newId } from '@oppenheimer/backend-ddd';
import type { OrganizationId } from '@oppenheimer/shared';
import type { BotHomeBackupMessage } from '@oppenheimer/shared/protocol';
import { None, Some } from 'oxide.ts';
import { testId } from '../../../../__tests__/ids.spec-support';
import { CLOCK, NOW } from '../../../__tests__/bot-clock.spec-support';
import {
  botDocumentRepositoryFake,
  botRepositoryFake,
} from '../../../__tests__/bots-ports.spec-support';
import type { BotRepositoryPort } from '../../../database/bot.repository.port';
import type { BotDocumentRepositoryPort } from '../../../database/bot-document.repository.port';
import { BotEntity } from '../../../domain/bot.entity';
import { BotDocumentEntity } from '../../../domain/documents/bot-document.entity';
import { RecordBotHomeBackupCommand } from '../record-bot-home-backup.command';
import { RecordBotHomeBackupCommandHandler } from '../record-bot-home-backup.command-handler';

/**
 * What a home's backup does to the record: each document a turn changed on
 * the host becomes its next revision, by the bot, so Settings shows what is
 * on the host. The conditional write is the repository's integration spec.
 */
const organizationId = newId<OrganizationId>();

function setup(options: { home?: boolean; runtime?: 'host' | 'oppenheimer' } = {}) {
  const bot = BotEntity.createNew({
    organizationId,
    createdByUserId: newId(),
    name: 'Ledger',
    description: '',
    avatarColor: 'mint',
    groupId: null,
    homeHostId: testId('host-1'),
    provider: 'glm',
  });
  bot.edit({ runtime: options.runtime ?? 'host' }, NOW);
  const document = (name: 'soul' | 'instructions', content: string) =>
    BotDocumentEntity.create({
      id: `${bot.id}:${name}`,
      props: {
        organizationId,
        botId: bot.id,
        name,
        content,
        revision: 1,
        updatedBy: 'user',
        updatedByUserId: null,
      },
    });
  const soul = document('soul', 'From the record.');
  const instructions = document('instructions', '');
  const bots = {
    findForHomeHost: vi.fn<BotRepositoryPort['findForHomeHost']>(async () =>
      options.home === false ? None : Some(bot),
    ),
  } satisfies Pick<BotRepositoryPort, 'findForHomeHost'>;
  const documents = {
    findAllForTurn: vi.fn<BotDocumentRepositoryPort['findAllForTurn']>(async () => [
      soul,
      instructions,
    ]),
    save: vi.fn<BotDocumentRepositoryPort['save']>(async () => 'saved'),
  } satisfies Pick<BotDocumentRepositoryPort, 'findAllForTurn' | 'save'>;
  const handler = new RecordBotHomeBackupCommandHandler(
    botRepositoryFake(bots),
    botDocumentRepositoryFake(documents),
    CLOCK,
  );
  const backup = (step: string, soulOnHost: string | null): BotHomeBackupMessage => ({
    type: 'bot.home.backup',
    bot: bot.id,
    commit: 'c0ffee1',
    step,
    documents: { soul: soulOnHost, instructions: '', memory: '- likes CSV' },
    entries: [],
  });
  const record = (message: BotHomeBackupMessage) =>
    handler.execute(new RecordBotHomeBackupCommand({ hostId: testId('host-1'), backup: message }));
  return { soul, documents, bots, record, backup };
}

describe('RecordBotHomeBackupCommandHandler', () => {
  it('makes a document the bot changed on its host the next revision, by the bot', async () => {
    const { soul, documents, record, backup } = setup();
    await record(backup('turn t-1', 'I am Ledger, and I keep the books.'));
    expect(documents.save).toHaveBeenCalledTimes(1);
    expect(documents.save).toHaveBeenCalledWith(soul);
    expect(soul.pendingRevision).toMatchObject({
      revision: 2,
      author: 'bot',
      note: 'turn t-1',
      createdAt: NOW,
    });
  });

  it('writes nothing for a document left out or unchanged', async () => {
    const { documents, record, backup } = setup();
    await record(backup('turn t-1', null));
    expect(documents.save).not.toHaveBeenCalled();
  });

  it('leaves a backup of a Settings write to that write, which saved it', async () => {
    const { documents, bots, record, backup } = setup();
    await record(backup('settings s-1', 'Changed on the host.'));
    expect(bots.findForHomeHost).not.toHaveBeenCalled();
    expect(documents.save).not.toHaveBeenCalled();
  });

  it('takes nothing from a host that is not the bot’s home, or for a bot that works in Oppenheimer', async () => {
    for (const options of [{ home: false }, { runtime: 'oppenheimer' as const }]) {
      const { documents, record, backup } = setup(options);
      await record(backup('turn t-1', 'Something else.'));
      expect(documents.save).not.toHaveBeenCalled();
    }
  });
});
