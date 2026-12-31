import { Inject } from '@nestjs/common';
import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { Clock, requireFound } from '@oppenheimer/backend-core';
import type { AggregateID } from '@oppenheimer/backend-ddd';
import {
  BotDocumentConflictError,
  BotDocumentNotFoundError,
  BotRevisionNotFoundError,
} from '../../application/bot-errors.factory';
import { BotLookupResolver } from '../../application/bot-lookup.resolver';
import { BotHomeDocumentPolicy } from '../../application/home/bot-home-document.policy';
import { BOT_DOCUMENT_REPOSITORY } from '../../bots.di-tokens';
import type { BotDocumentRepositoryPort } from '../../database/bot-document.repository.port';
import { userActor } from '../../domain/bot.types';
import { RevertBotDocumentCommand } from './revert-bot-document.command';

/**
 * Go back to an earlier revision by writing its content as the next one, so
 * the history keeps what is being reverted. Reverting to what is already
 * current makes no revision. For a bot that works on its host the restore is
 * written into its home first, as a save is.
 */
@CommandHandler(RevertBotDocumentCommand)
export class RevertBotDocumentCommandHandler
  implements ICommandHandler<RevertBotDocumentCommand, AggregateID>
{
  constructor(
    private readonly lookup: BotLookupResolver,
    @Inject(BOT_DOCUMENT_REPOSITORY)
    private readonly documents: BotDocumentRepositoryPort,
    private readonly homes: BotHomeDocumentPolicy,
    private readonly clock: Clock,
  ) {}

  async execute({ scope, botId, name, revision }: RevertBotDocumentCommand): Promise<AggregateID> {
    const documentName = this.lookup.documentName(name);
    const bot = await this.lookup.bot(scope, botId);
    const [found, earlier] = await Promise.all([
      this.documents.findOne(scope, bot.id, documentName),
      this.documents.findRevision(scope, bot.id, documentName, revision),
    ]);
    const document = requireFound(found, BotDocumentNotFoundError);
    const target = requireFound(earlier, BotRevisionNotFoundError, {
      detail: `${documentName} has no revision ${revision}`,
    });
    const base = document.content;
    const revisionShown = document.revision;
    const now = this.clock.now().toDate();
    if (document.revertTo(target, userActor(scope.userId), now) === 'unchanged') return bot.id;
    // A bot that works on its host takes the restore there first, or the
    // next backup of its home would bring the text it replaced back.
    await this.homes.writeThrough(bot, documentName, {
      content: target.content,
      base,
      revision: revisionShown,
    });
    if ((await this.documents.save(document)) === 'conflict') {
      throw new BotDocumentConflictError({
        detail: `${documentName} was saved by someone else at the same time`,
      });
    }
    return bot.id;
  }
}
