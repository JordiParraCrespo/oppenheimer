import { Inject } from '@nestjs/common';
import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { AppError } from '@oppenheimer/backend-core';
import type { BotLookupPort } from '../../../bots/application/bot-lookup.port';
import { BOT_LOOKUP } from '../../../bots/bots.di-tokens';
import { BotErrors } from '../../../bots/domain/bots.errors';
import { BotFollowUpResolver } from '../../application/bot-follow-up.resolver';
import { CancelBotFollowUpCommand } from './cancel-bot-follow-up.command';

/**
 * Stop a bot's follow-up from the console: no check runs after it, a check
 * already queued is cancelled and one running is asked to stop
 * (`BotFollowUpResolver`). One that already ended is left as it is; one the
 * bot does not hold is `BOTS_051`.
 */
@CommandHandler(CancelBotFollowUpCommand)
export class CancelBotFollowUpCommandHandler
  implements ICommandHandler<CancelBotFollowUpCommand, string>
{
  constructor(
    @Inject(BOT_LOOKUP) private readonly lookup: BotLookupPort,
    private readonly ending: BotFollowUpResolver,
  ) {}

  async execute({ scope, botId, followUpId, metadata }: CancelBotFollowUpCommand): Promise<string> {
    const bot = await this.lookup.bot(scope, botId);
    const result = await this.ending.cancel(
      bot.organizationId,
      bot.id,
      followUpId,
      metadata.correlationId,
    );
    if (result.outcome === 'missing') {
      throw new AppError(BotErrors.FOLLOW_UP_NOT_FOUND, {
        detail: `The bot has no follow-up ${followUpId}`,
        extensions: { followUpId },
      });
    }
    return followUpId;
  }
}
