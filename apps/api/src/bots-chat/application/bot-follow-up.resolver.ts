import { Inject, Injectable, Logger } from '@nestjs/common';
import { BOT_FOLLOW_UP_REPOSITORY, BOT_STREAM, BOT_TURN_REPOSITORY } from '../bots-chat.di-tokens';
import type { BotFollowUpRepositoryPort } from '../database/bot-follow-up.repository.port';
import type { BotTurnRepositoryPort } from '../database/bot-turn.repository.port';
import type { BotFollowUpEntity } from '../domain/bot-follow-up.entity';
import { followUpKeyPrefix } from '../domain/bot-follow-up.policy';
import type { BotStreamPort } from '../infrastructure/bot-stream.port';

/** How many times a write that lost to another writer is made again on a fresh read. */
const WRITE_TRIES = 3;

/**
 * What ending a follow-up owes besides its row: a check already queued is
 * cancelled, and one running is asked to stop, so nothing it would say
 * reaches the person after the follow-up ended. Shared by the person's
 * cancel (the console, the bot's `cancel_follow_up`), the owner losing
 * access, and a due job that finds the follow-up ended.
 */
@Injectable()
export class BotFollowUpResolver {
  private readonly logger = new Logger(BotFollowUpResolver.name);

  constructor(
    @Inject(BOT_FOLLOW_UP_REPOSITORY) private readonly followUps: BotFollowUpRepositoryPort,
    @Inject(BOT_TURN_REPOSITORY) private readonly turns: BotTurnRepositoryPort,
    @Inject(BOT_STREAM) private readonly stream: BotStreamPort,
  ) {}

  /**
   * Cancels the bot's follow-up: `cancelled` when this call ended it,
   * `ended` when it had ended already (as what), `missing` when the bot has
   * no follow-up by that id.
   */
  async cancel(
    organizationId: string,
    botId: string,
    followUpId: string,
    correlationId: string | null,
  ): Promise<
    { outcome: 'cancelled' | 'ended'; followUp: BotFollowUpEntity } | { outcome: 'missing' }
  > {
    for (let tries = 1; ; tries += 1) {
      const followUp = await this.followUps.findOne(organizationId, followUpId);
      if (!followUp || followUp.botId !== botId) return { outcome: 'missing' };
      if (!followUp.active) return { outcome: 'ended', followUp };
      followUp.cancel(new Date());
      if (await this.followUps.write(followUp, null, correlationId)) {
        await this.stopChecks(followUp, correlationId);
        this.logger.log({ message: 'A bot follow-up was cancelled', followUpId, botId });
        return { outcome: 'cancelled', followUp };
      }
      if (tries >= WRITE_TRIES) throw new Error(`Follow-up ${followUpId} kept moving`);
    }
  }

  /**
   * Cancels the follow-up's checks that are queued, and asks the one
   * running to stop: its turn is keyed by the follow-up
   * (`followUpKeyPrefix`), and runs in the bot's console chat.
   */
  async stopChecks(followUp: BotFollowUpEntity, correlationId: string | null): Promise<void> {
    const prefix = followUpKeyPrefix(followUp.id);
    const queued = await this.turns.findQueuedBySourcePrefix(
      followUp.organizationId,
      followUp.botId,
      prefix,
    );
    for (const turn of queued) {
      turn.end('cancelled', new Date());
      if (await this.turns.finish(turn, correlationId)) {
        await this.stream.publish(followUp.botId, {
          type: 'turn',
          turnId: turn.id,
          status: 'cancelled',
        });
      }
    }
    const running = await this.turns.findRunningIn(followUp.organizationId, followUp.botId);
    if (running?.sourceKey?.startsWith(prefix)) {
      await this.turns.requestCancel(running, new Date());
    }
  }
}
