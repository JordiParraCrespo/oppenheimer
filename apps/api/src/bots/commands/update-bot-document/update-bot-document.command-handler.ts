import { randomUUID } from 'node:crypto';
import { Inject } from '@nestjs/common';
import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { AppError, requireFound } from '@oppenheimer/backend-core';
import type { AggregateID } from '@oppenheimer/backend-ddd';
import type { BotHomeFilesPort } from '../../application/bot-home-files.port';
import { BotLookupResolver } from '../../application/bot-lookup.resolver';
import { BOT_DOCUMENT_REPOSITORY, BOT_HOME_FILES } from '../../bots.di-tokens';
import type { BotDocumentRepositoryPort } from '../../database/bot-document.repository.port';
import { userActor } from '../../domain/bot.types';
import { BOT_HOME_FILE_OF, botDocumentsOnHost, botHomeName } from '../../domain/bot-home.policy';
import { BotErrors } from '../../domain/bots.errors';
import { UpdateBotDocumentCommand } from './update-bot-document.command';

/**
 * Save a document from Settings → Instructions. It lands only over the
 * revision the editor loaded: a stale save is refused with the revision that is
 * current now, never merged and never silently winning. Saving what is already
 * there makes no revision. For a bot that works on its host the document is
 * written into its home there first, and saved here only once the host took
 * it: a host that is away or refuses leaves both as they were.
 */
@CommandHandler(UpdateBotDocumentCommand)
export class UpdateBotDocumentCommandHandler
  implements ICommandHandler<UpdateBotDocumentCommand, AggregateID>
{
  constructor(
    private readonly lookup: BotLookupResolver,
    @Inject(BOT_DOCUMENT_REPOSITORY)
    private readonly documents: BotDocumentRepositoryPort,
    @Inject(BOT_HOME_FILES)
    private readonly homes: BotHomeFilesPort,
  ) {}

  async execute(command: UpdateBotDocumentCommand): Promise<AggregateID> {
    const { scope, botId, name, input } = command;
    const documentName = this.lookup.documentName(name);
    const bot = await this.lookup.bot(scope, botId);
    const document = requireFound(
      await this.documents.findOne(scope, bot.id, documentName),
      BotErrors.DOCUMENT_NOT_FOUND,
    );
    // What Settings showed, so the host refuses a save over an edit the bot
    // made there that has not reached this record yet.
    const base = document.content;
    const outcome = document.write({
      content: input.content,
      baseRevision: input.baseRevision,
      actor: userActor(scope.userId),
      note: input.note,
    });
    if (outcome === 'stale') {
      throw new AppError(BotErrors.DOCUMENT_CONFLICT, {
        detail: `${documentName} is at revision ${document.revision}, not ${input.baseRevision}`,
        extensions: { revision: document.revision },
      });
    }
    if (outcome === 'written' && botDocumentsOnHost(bot) && bot.homeHostId) {
      const onHost = await this.homes.write(bot.homeHostId, {
        home: botHomeName(bot.id),
        bot: bot.id,
        file: BOT_HOME_FILE_OF[documentName],
        content: input.content,
        base,
        step: randomUUID(),
      });
      if (onHost.kind === 'changed') {
        throw new AppError(BotErrors.DOCUMENT_CONFLICT, {
          detail: `${documentName} changed on the bot's host since it was loaded; reload it to see the bot's edit`,
          extensions: { revision: input.baseRevision },
        });
      }
      if (onHost.kind !== 'written' && onHost.kind !== 'no_home') {
        throw new AppError(BotErrors.HOME_UNREACHABLE, {
          detail: 'detail' in onHost && onHost.detail ? onHost.detail : onHost.kind,
          extensions: { reason: onHost.kind },
        });
      }
    }
    if (outcome === 'written' && (await this.documents.save(document)) === 'conflict') {
      throw new AppError(BotErrors.DOCUMENT_CONFLICT, {
        detail: `${documentName} was saved by someone else at the same time`,
      });
    }
    return bot.id;
  }
}
