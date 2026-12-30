import { Inject, Injectable } from '@nestjs/common';
import { BOT_STREAM, BOT_TURN_REPOSITORY } from '../../bots-chat.di-tokens';
import type { BotTurnRepositoryPort } from '../../database/bot-turn.repository.port';
import type { BotMessageEntity } from '../../domain/messages/bot-message.entity';
import type { BotTurnEntity } from '../../domain/turns/bot-turn.entity';
import type { BotStreamPort } from '../../infrastructure/bot-stream.port';
import type { BotWakeTurnOutcome, BotWakeTurnsPort } from './bot-wake-turns.port';

/** The turn in the bot's queue, then the word of it to whoever has the chat open. */
@Injectable()
export class BotWakeTurnsResolver implements BotWakeTurnsPort {
  constructor(
    @Inject(BOT_TURN_REPOSITORY) private readonly turns: BotTurnRepositoryPort,
    @Inject(BOT_STREAM) private readonly stream: BotStreamPort,
  ) {}

  async queue(
    turn: BotTurnEntity,
    opening: BotMessageEntity,
    correlationId: string | null,
  ): Promise<BotWakeTurnOutcome> {
    const queued = await this.turns.enqueueOnce(turn, opening, correlationId, null);
    if (queued.outcome === 'missing' || queued.outcome === 'existing') return queued.outcome;
    // `busy` answers only a `busyPrefix` or a limit per hour, and a wake has neither.
    if (queued.outcome !== 'busy') {
      await this.stream.publish(turn.botId, {
        type: 'turn',
        turnId: queued.turnId,
        status: 'queued',
      });
    }
    return 'queued';
  }
}
