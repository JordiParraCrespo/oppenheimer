import { Inject, Logger } from '@nestjs/common';
import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { Clock } from '@oppenheimer/backend-core';
import type { UserId } from '@oppenheimer/shared';
import { BotFollowUpResolver } from '../../application/follow-ups/bot-follow-up.resolver';
import { BotModelAccessResolver } from '../../application/turns/bot-model-access.resolver';
import { BotOwnerScopeResolver } from '../../application/turns/bot-owner-scope.resolver';
import { BOT_FOLLOW_UP_REPOSITORY } from '../../bots-chat.di-tokens';
import type { BotFollowUpRepositoryPort } from '../../database/bot-follow-up.repository.port';
import type { BotFollowUpEntity } from '../../domain/follow-ups/bot-follow-up.entity';
import {
  followUpExpiryIsHeard,
  followUpJobAction,
  nextFollowUpJob,
} from '../../domain/follow-ups/bot-follow-up.policy';
import type { WakeBot } from '../../domain/turns/bot-wake-turn.factory';
import { WakeOnFollowUpCommand } from './wake-on-follow-up.command';

/** How many times a due job decides again after another writer moved the row first. */
const CLAIM_TRIES = 3;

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
    private readonly access: BotModelAccessResolver,
    private readonly owners: BotOwnerScopeResolver,
    private readonly ending: BotFollowUpResolver,
    private readonly clock: Clock,
  ) {}

  async execute({ job, metadata }: WakeOnFollowUpCommand): Promise<void> {
    const found = await this.followUps.findOne(job.organizationId, job.followUpId);
    const first = found.isSome() ? found.unwrap() : null;
    if (!first || followUpJobAction(first, job) === 'skip') {
      this.logger.log({ message: 'Follow-up job skipped', ...job, status: first?.status });
      return;
    }
    const bot = await this.access.findBot(first.organizationId, first.botId);
    const ownerUserId = bot?.createdByUserId ?? null;
    const owner = bot ? await this.owners.resolve(first.organizationId, ownerUserId) : null;
    if (!bot || !ownerUserId || !owner) {
      await this.ending.cancel(first.organizationId, first.botId, first.id, null);
      this.logger.log({ message: 'Follow-up cancelled: the bot or its owner is gone', ...job });
      return;
    }
    for (let tries = 1; ; tries += 1) {
      const current =
        tries === 1 ? found : await this.followUps.findOne(job.organizationId, job.followUpId);
      if (current.isNone()) return;
      const followUp = current.unwrap();
      const action = followUpJobAction(followUp, job);
      if (action === 'skip') return;
      if (await this.act(followUp, action, job, bot, ownerUserId, metadata)) return;
      // Another writer moved the row (a check's report, a cancel): decide
      // again on what it holds now, and past the tries let the worker retry
      // the job, never drop it, or the follow-up would have nothing due.
      // allow(plain-error): a queue's job, which nobody waits for
      if (tries >= CLAIM_TRIES) throw new Error(`Follow-up ${job.followUpId} kept moving`);
    }
  }

  /** Does what the job's action asks; false when its write lost to another writer. */
  private async act(
    followUp: BotFollowUpEntity,
    action: Exclude<ReturnType<typeof followUpJobAction>, 'skip'>,
    job: WakeOnFollowUpCommand['job'],
    bot: WakeBot,
    ownerUserId: UserId,
    metadata: WakeOnFollowUpCommand['metadata'],
  ): Promise<boolean> {
    if (action === 'expire') {
      followUp.expire(this.clock.now().toDate());
      if (!(await this.followUps.write(followUp, null, metadata.correlationId))) return false;
    }
    if (action === 'expire' || action === 'requeue_expiry') {
      if (!followUpExpiryIsHeard(followUp.notify)) return true;
      await this.ending.queueCheck(
        followUp,
        { bot, ownerUserId, step: followUp.looks, kind: 'expired' },
        metadata.correlationId,
      );
      return true;
    }
    if (action === 'look') {
      const next = nextFollowUpJob(followUp, job.step, this.clock.now().toDate());
      followUp.claimLook(next.at);
      if (!(await this.followUps.write(followUp, next, metadata.correlationId))) return false;
    }
    await this.ending.queueCheck(
      followUp,
      { bot, ownerUserId, step: job.step, kind: 'look' },
      metadata.correlationId,
    );
    return true;
  }
}
