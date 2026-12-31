import { Inject } from '@nestjs/common';
import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { wakeTurnOf } from '../../../../domain/turns/bot-wake-turn.factory';
import { toTaskWake } from '../../application/projects/bot-plan-text.policy';
import { BotPlanWatchResolver } from '../../application/projects/bot-plan-watch.resolver';
import { BotSessionWakeResolver } from '../../application/sessions/bot-session-wake.resolver';
import { BotSubscriptionSubjectResolver } from '../../application/subscriptions/bot-subscription-subject.resolver';
import type { BotSubscriptionRepositoryPort } from '../../database/bot-subscription.repository.port';
import { taskWakeFor, taskWakeTurn } from '../../domain/subscriptions/bot-task-wake.policy';
import { BOT_SUBSCRIPTION_REPOSITORY } from '../../work.di-tokens';
import { WakeOnTaskActivityCommand } from './wake-on-task-activity.command';

/**
 * A change to a task on a project or milestone a bot follows. The bot and its
 * owner are resolved again, as for any wake, and so is what it follows, as that
 * owner reads it now: a project or milestone the owner can no longer read ends
 * the subscription. It is the one wake path
 * (`BotSessionWakeResolver.queueTurn`), keyed by the subscription and the
 * change, so a change delivered twice queues one turn and counts one wake.
 */
@CommandHandler(WakeOnTaskActivityCommand)
export class WakeOnTaskActivityCommandHandler
  implements ICommandHandler<WakeOnTaskActivityCommand, void>
{
  constructor(
    @Inject(BOT_SUBSCRIPTION_REPOSITORY)
    private readonly subscriptions: BotSubscriptionRepositoryPort,
    private readonly subjects: BotSubscriptionSubjectResolver,
    private readonly plans: BotPlanWatchResolver,
    private readonly wakes: BotSessionWakeResolver,
  ) {}

  async execute(command: WakeOnTaskActivityCommand): Promise<void> {
    const found = await this.subscriptions.findForWake(command.subscriptionId);
    if (found.isNone()) return;
    const subscription = found.unwrap();
    const plan = subscription.plan;
    if (!plan) return;
    if (taskWakeFor({ botId: subscription.botId, ...plan }, command.change).kind === 'skip') return;
    const acting = await this.subjects.resolveOwner(subscription);
    if (!acting) return this.wakes.end(subscription, 'access_lost');
    const followedName = await this.plans.nameOf(acting.owner, plan.scope, plan.id);
    if (followedName === null) return this.wakes.end(subscription, 'access_lost');

    const wake = toTaskWake(subscription, plan, command.change, {
      followedName,
      ownerUserId: acting.ownerUserId,
    });
    const built = taskWakeTurn(wakeTurnOf(subscription, acting.bot, acting.ownerUserId), wake);
    const queued = await this.wakes.queueTurn(subscription, built, command.metadata.correlationId);
    if (queued === 'queued') await this.subscriptions.countWake(subscription.id);
  }
}
