import { Inject, Injectable, Logger } from '@nestjs/common';
import { BotTurnMapper } from '../../bot-turn.mapper';
import {
  BOT_FOLLOW_UP_REPOSITORY,
  BOT_STREAM,
  BOT_TURN_REPOSITORY,
} from '../../bots-chat.di-tokens';
import type { BotFollowUpRepositoryPort } from '../../database/bot-follow-up.repository.port';
import type { BotTurnRepositoryPort } from '../../database/bot-turn.repository.port';
import { checkBackTurn } from '../../domain/follow-ups/bot-check-back.policy';
import type { BotFollowUpEntity } from '../../domain/follow-ups/bot-follow-up.entity';
import { followUpKeyPrefix } from '../../domain/follow-ups/bot-follow-up.policy';
import type { BotStreamPort } from '../../infrastructure/bot-stream.port';

/** The bot a check's turn is queued on, as the turn mapper reads it. */
export type CheckBot = Parameters<BotTurnMapper['toCheckBackTurnProps']>[1];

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
    private readonly mapper: BotTurnMapper,
  ) {}

  /**
   * Queues a check's turn (a look, or the telling of an expiry), keyed so a
   * job delivered twice queues one, then reads the follow-up again: one
   * cancelled meanwhile has its checks stopped, this turn with them, so a
   * cancel that read the queue before the turn was in it still holds.
   */
  async queueCheck(
    followUp: BotFollowUpEntity,
    check: { bot: CheckBot; ownerUserId: string; step: number; kind: 'look' | 'expired' },
    correlationId: string | null,
  ): Promise<void> {
    const { bot, ownerUserId, step, kind } = check;
    const { turn, opening } = checkBackTurn(
      this.mapper.toCheckBackTurnProps(
        BotTurnMapper.toFollowUpTurnReach(followUp),
        bot,
        ownerUserId,
      ),
      { chainId: followUp.id, step, chainStartedAt: followUp.createdAt, about: followUp.target },
      { kind, followUp },
    );
    const queued = await this.turns.enqueueOnce(turn, opening, correlationId, null);
    if (queued.outcome === 'staged' || queued.outcome === 'waiting') {
      await this.stream.publish(bot.id, { type: 'turn', turnId: queued.turnId, status: 'queued' });
    }
    if (kind !== 'look') return;
    const now = await this.followUps.findOne(followUp.organizationId, followUp.id);
    if (now?.status === 'cancelled') await this.stopChecks(now, correlationId);
  }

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
      if (!followUp.active) {
        // A cancel whose clean-up failed after the row committed is made
        // again: stopping checks that are already stopped changes nothing.
        if (followUp.status === 'cancelled') await this.stopChecks(followUp, correlationId);
        return { outcome: 'ended', followUp };
      }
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
