import { Inject, Logger } from '@nestjs/common';
import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { BotFollowUpResolver } from '../../application/bot-follow-up.resolver';
import { BotModelAccessResolver } from '../../application/bot-model-access.resolver';
import { BotOwnerScopeResolver } from '../../application/bot-owner-scope.resolver';
import { BotTurnMapper } from '../../bot-turn.mapper';
import {
  BOT_FOLLOW_UP_REPOSITORY,
  BOT_STREAM,
  BOT_TURN_REPOSITORY,
} from '../../bots-chat.di-tokens';
import type { BotFollowUpRepositoryPort } from '../../database/bot-follow-up.repository.port';
import type { BotTurnRepositoryPort } from '../../database/bot-turn.repository.port';
import { checkBackTurn } from '../../domain/bot-check-back.policy';
import type { BotFollowUpEntity } from '../../domain/bot-follow-up.entity';
import {
  followUpExpiryIsHeard,
  followUpJobAction,
  nextFollowUpJob,
} from '../../domain/bot-follow-up.policy';
import type { BotStreamPort } from '../../infrastructure/bot-stream.port';
import { WakeOnFollowUpCommand } from './wake-on-follow-up.command';

/**
 * A follow-up's job, due now, read against the row as it is
 * (`followUpJobAction`). A look claims its count and stages the next job in
 * one write, before its turn is queued, so the checks go on whether or not
 * the turn reports; the turn is keyed by the follow-up and the count, so a
 * job delivered twice queues one. An ended follow-up, or a job another
 * delivery moved past, does nothing. A bot gone, or an owner who left the
 * workspace, cancels it. The expiry ends it, and its turn tells the person
 * unless the follow-up tells only a success.
 */
@CommandHandler(WakeOnFollowUpCommand)
export class WakeOnFollowUpCommandHandler implements ICommandHandler<WakeOnFollowUpCommand, void> {
  private readonly logger = new Logger(WakeOnFollowUpCommandHandler.name);

  constructor(
    @Inject(BOT_FOLLOW_UP_REPOSITORY) private readonly followUps: BotFollowUpRepositoryPort,
    @Inject(BOT_TURN_REPOSITORY) private readonly turns: BotTurnRepositoryPort,
    @Inject(BOT_STREAM) private readonly stream: BotStreamPort,
    private readonly access: BotModelAccessResolver,
    private readonly owners: BotOwnerScopeResolver,
    private readonly ending: BotFollowUpResolver,
    private readonly mapper: BotTurnMapper,
  ) {}

  async execute({ job, metadata }: WakeOnFollowUpCommand): Promise<void> {
    const followUp = await this.followUps.findOne(job.organizationId, job.followUpId);
    const action = followUp ? followUpJobAction(followUp, job) : 'skip';
    if (!followUp || action === 'skip') {
      this.logger.log({ message: 'Follow-up job skipped', ...job, status: followUp?.status });
      return;
    }
    const bot = await this.access.findBot(followUp.organizationId, followUp.botId);
    const ownerUserId = bot?.createdByUserId ?? null;
    const owner = bot ? await this.owners.resolve(followUp.organizationId, ownerUserId) : null;
    if (!bot || !ownerUserId || !owner) {
      await this.ending.cancel(followUp.organizationId, followUp.botId, followUp.id, null);
      this.logger.log({ message: 'Follow-up cancelled: the bot or its owner is gone', ...job });
      return;
    }
    const now = new Date();
    if (action === 'expire' || action === 'requeue_expiry') {
      if (action === 'expire') {
        followUp.expire(now);
        if (!(await this.followUps.write(followUp, null, metadata.correlationId))) return;
      }
      if (!followUpExpiryIsHeard(followUp.notify)) return;
      await this.queue(followUp, bot, ownerUserId, followUp.looks, 'expired', metadata);
      return;
    }
    if (action === 'look') {
      const next = nextFollowUpJob(followUp, job.step, now);
      followUp.claimLook(next.at);
      if (!(await this.followUps.write(followUp, next, metadata.correlationId))) return;
    }
    await this.queue(followUp, bot, ownerUserId, job.step, 'look', metadata);
  }

  /**
   * Queues the look's (or the expiry's) turn, then reads the follow-up again:
   * one cancelled meanwhile has its checks stopped, this turn with them, so
   * a cancel that read the queue before the turn was in it still holds.
   */
  private async queue(
    followUp: BotFollowUpEntity,
    bot: Parameters<BotTurnMapper['toCheckBackTurnProps']>[1],
    ownerUserId: string,
    step: number,
    kind: 'look' | 'expired',
    metadata: WakeOnFollowUpCommand['metadata'],
  ): Promise<void> {
    const { turn, opening } = checkBackTurn(
      this.mapper.toCheckBackTurnProps(
        BotTurnMapper.toFollowUpTurnReach(followUp),
        bot,
        ownerUserId,
      ),
      { chainId: followUp.id, step, chainStartedAt: followUp.createdAt, about: followUp.target },
      { kind, followUp },
    );
    const queued = await this.turns.enqueueOnce(turn, opening, metadata.correlationId, null);
    if (queued.outcome === 'staged' || queued.outcome === 'waiting') {
      await this.stream.publish(bot.id, { type: 'turn', turnId: queued.turnId, status: 'queued' });
    }
    if (kind !== 'look') return;
    const now = await this.followUps.findOne(followUp.organizationId, followUp.id);
    if (now?.status === 'cancelled') await this.ending.stopChecks(now, metadata.correlationId);
  }
}
