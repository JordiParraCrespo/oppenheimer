import { Inject } from '@nestjs/common';
import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { Clock, requireFound } from '@oppenheimer/backend-core';
import type { AggregateID } from '@oppenheimer/backend-ddd';
import {
  BotDocumentConflictError,
  BotDocumentNotFoundError,
} from '../../application/bot-errors.factory';
import { BotLookupResolver } from '../../application/bot-lookup.resolver';
import { BotHomeDocumentPolicy } from '../../application/home/bot-home-document.policy';
import { BOT_DOCUMENT_REPOSITORY } from '../../bots.di-tokens';
import type { BotDocumentRepositoryPort } from '../../database/bot-document.repository.port';
import { userActor } from '../../domain/bot.types';
import { UpdateBotDocumentCommand } from './update-bot-document.command';

/**
 * Save a document the person edited, in Settings → Instructions or beside the
 * chat. It lands only over the revision it was typed over: a stale save is refused with the revision that is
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
    private readonly homes: BotHomeDocumentPolicy,
    private readonly clock: Clock,
  ) {}

  async execute(command: UpdateBotDocumentCommand): Promise<AggregateID> {
    const { scope, botId, name, input } = command;
    const documentName = this.lookup.documentName(name);
    const bot = await this.lookup.bot(scope, botId);
    const document = requireFound(
      await this.documents.findOne(scope, bot.id, documentName),
      BotDocumentNotFoundError,
    );
    // What Settings showed, so the host refuses a save over an edit the bot
    // made there that has not reached this record yet.
    const base = document.content;
    const outcome = document.write(
      {
        content: input.content,
        baseRevision: input.baseRevision,
        actor: userActor(scope.userId),
        note: input.note,
      },
      this.clock.now().toDate(),
    );
    if (outcome === 'stale') {
      throw new BotDocumentConflictError({
        detail: `${documentName} is at revision ${document.revision}, not ${input.baseRevision}`,
        extensions: { revision: document.revision },
      });
    }
    if (outcome === 'written') {
      await this.homes.writeThrough(bot, documentName, {
        content: input.content,
        base,
        revision: input.baseRevision,
      });
    }
    if (outcome === 'written' && (await this.documents.save(document)) === 'conflict') {
      throw new BotDocumentConflictError({
        detail: `${documentName} was saved by someone else at the same time`,
      });
    }
    return bot.id;
  }
}
