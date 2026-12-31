import { Inject, Logger } from '@nestjs/common';
import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { Clock } from '@oppenheimer/backend-core';
import { BOT_DOCUMENT_NAMES } from '@oppenheimer/shared';
import { BOT_DOCUMENT_REPOSITORY, BOT_REPOSITORY } from '../../bots.di-tokens';
import type { BotRepositoryPort } from '../../database/bot.repository.port';
import type { BotDocumentRepositoryPort } from '../../database/bot-document.repository.port';
import { backupOfSettingsWrite, botDocumentsOnHost } from '../../domain/home/bot-home.policy';
import { RecordBotHomeBackupCommand } from './record-bot-home-backup.command';

/**
 * What a bot's home holds after a turn, as its host reported it: each
 * document the turn changed becomes the document's next revision, by the
 * bot, so Settings shows what is on the host. Only the bot's own home host
 * speaks for it, and only while the bot works there; a backup of a write
 * Settings made is already saved by that write. A revision another write
 * landed first is left to the next backup, which carries the home again.
 */
@CommandHandler(RecordBotHomeBackupCommand)
export class RecordBotHomeBackupCommandHandler
  implements ICommandHandler<RecordBotHomeBackupCommand, void>
{
  private readonly logger = new Logger(RecordBotHomeBackupCommandHandler.name);

  constructor(
    @Inject(BOT_REPOSITORY)
    private readonly bots: BotRepositoryPort,
    @Inject(BOT_DOCUMENT_REPOSITORY)
    private readonly documents: BotDocumentRepositoryPort,
    private readonly clock: Clock,
  ) {}

  async execute({ hostId, backup }: RecordBotHomeBackupCommand): Promise<void> {
    if (backupOfSettingsWrite(backup.step)) return;
    const found = await this.bots.findForHomeHost(hostId, backup.bot);
    if (found.isNone() || !botDocumentsOnHost(found.unwrap())) {
      this.logger.warn({ message: 'a home backup for a bot not at home there', hostId });
      return;
    }
    const bot = found.unwrap();
    const documents = await this.documents.findAllForTurn(bot.organizationId, bot.id);
    const now = this.clock.now().toDate();
    for (const name of BOT_DOCUMENT_NAMES) {
      const content = backup.documents[name];
      const document = documents.find((each) => each.name === name);
      if (content === null || !document) continue;
      const outcome = document.write(
        {
          content,
          baseRevision: document.revision,
          actor: { kind: 'bot' },
          note: backup.step,
        },
        now,
      );
      if (outcome === 'written' && (await this.documents.save(document)) === 'conflict') {
        this.logger.warn({
          message: 'a home backup lost to a write at the same time',
          botId: bot.id,
        });
      }
    }
  }
}
