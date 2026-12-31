import { Inject } from '@nestjs/common';
import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { Clock, requireFound } from '@oppenheimer/backend-core';
import { BotsChatTurnNotFoundError } from '../../application/bots-chat-errors.factory';
import { BOT_STREAM, BOT_TURN_REPOSITORY } from '../../bots-chat.di-tokens';
import type { BotTurnRepositoryPort } from '../../database/bot-turn.repository.port';
import type { BotStreamPort } from '../../infrastructure/bot-stream.port';
import { CancelBotTurnCommand } from './cancel-bot-turn.command';

/**
 * Stop a turn. A queued turn is cancelled here and the bot's next
 * one becomes due; a running one is asked to stop, and its worker ends it
 * within a second. A turn that already ended is left as it is.
 */
@CommandHandler(CancelBotTurnCommand)
export class CancelBotTurnCommandHandler implements ICommandHandler<CancelBotTurnCommand, string> {
  constructor(
    @Inject(BOT_TURN_REPOSITORY) private readonly turns: BotTurnRepositoryPort,
    @Inject(BOT_STREAM) private readonly stream: BotStreamPort,
    private readonly clock: Clock,
  ) {}

  async execute({ scope, botId, turnId, metadata }: CancelBotTurnCommand): Promise<string> {
    const turn = requireFound(
      await this.turns.findOne(scope, botId, turnId),
      BotsChatTurnNotFoundError,
    );
    const now = this.clock.now().toDate();
    if (turn.status === 'running') {
      await this.turns.requestCancel(turn, now);
      return turn.id;
    }
    if (turn.status !== 'queued') return turn.id;
    turn.end('cancelled', now);
    if (await this.turns.finish(turn, metadata.correlationId)) {
      await this.stream.publish(botId, { type: 'turn', turnId, status: 'cancelled' });
    }
    return turn.id;
  }
}
