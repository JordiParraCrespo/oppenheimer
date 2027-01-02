import { Inject, Injectable } from '@nestjs/common';
import { BOT_STREAM } from '../../bots-chat.di-tokens';
import type { BotTurnEntity } from '../../domain/turns/bot-turn.entity';
import type { BotStreamPort } from '../../infrastructure/bot-stream.port';
import { BotTurnAftermathPolicy } from './bot-turn-aftermath.policy';
import { BotTurnStoreResolver } from './bot-turn-store.resolver';
import { TurnWriteFactory } from './turn-write.factory';

/**
 * Closes a turn that ended: stores how it went, which also makes the bot's next
 * queued turn due, says so to the chat and asks what the bot's upkeep is owed
 * (`BotTurnAftermathPolicy`).
 */
@Injectable()
export class BotTurnClosePolicy {
  constructor(
    private readonly store: BotTurnStoreResolver,
    @Inject(BOT_STREAM) private readonly stream: BotStreamPort,
    private readonly writes: TurnWriteFactory,
    private readonly aftermath: BotTurnAftermathPolicy,
  ) {}

  async close(turn: BotTurnEntity, correlationId: string): Promise<void> {
    // Before it reads as ended: a chat that connects after never gets a snapshot of it.
    await this.stream.forget(turn.botId, turn.id);
    if (!(await this.store.finish(turn, correlationId))) return;
    await this.writes.announce(turn);
    await this.aftermath.afterTurn(turn, correlationId);
  }
}
