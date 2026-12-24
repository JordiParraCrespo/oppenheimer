import { Inject } from '@nestjs/common';
import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { Duration, Time } from '@oppenheimer/backend-core';
import { BotSubscriptionSubjectResolver } from '../../application/bot-subscription-subject.resolver';
import { BotSubscriptionMapper } from '../../bot-subscription.mapper';
import {
  BOT_STALL_CHECKS,
  BOT_STREAM,
  BOT_SUBSCRIPTION_REPOSITORY,
  BOT_TURN_REPOSITORY,
} from '../../bots-chat.di-tokens';
import type { BotSubscriptionRepositoryPort } from '../../database/bot-subscription.repository.port';
import type { BotTurnRepositoryPort } from '../../database/bot-turn.repository.port';
import { activityMarkOf, nextLookOf, readLook } from '../../domain/bot-session-look.policy';
import { checkFor, sessionWakeTurn } from '../../domain/bot-subscription.policy';
import type { BotStallChecksPort } from '../../infrastructure/bot-stall-checks.port';
import type { BotStreamPort } from '../../infrastructure/bot-stream.port';
import { CheckStalledSessionCommand } from './check-stalled-session.command';

/**
 * One check of a task a bot handed off: the session read again as the bot's
 * owner, held against what the last check saw (`readLook`), and `checkFor`
 * deciding. A task stuck short of every state that wakes the bot wakes it as
 * a stall, once per task; a task that moved since the last check wakes it for
 * a look at its progress, which it ends with `nothing_to_report` when all is
 * well; one with nothing new runs no turn. A day with nothing new wakes it
 * once to tell the person, and the looks stop. While the task is live the
 * next check is staged after the next gap (`nextLookOf`). Each wake is keyed by the
 * subscription, the task and what it is, so a retried job tells the bot once,
 * and none records anything on the subscription: the task's own end still wakes
 * the bot as before. A subscription gone, or a session the owner can no longer
 * read, is the wake path's to end; the check only stays quiet and stages no
 * more.
 */
@CommandHandler(CheckStalledSessionCommand)
export class CheckStalledSessionCommandHandler
  implements ICommandHandler<CheckStalledSessionCommand, void>
{
  constructor(
    @Inject(BOT_SUBSCRIPTION_REPOSITORY)
    private readonly subscriptions: BotSubscriptionRepositoryPort,
    @Inject(BOT_TURN_REPOSITORY) private readonly turns: BotTurnRepositoryPort,
    @Inject(BOT_STREAM) private readonly stream: BotStreamPort,
    private readonly subjects: BotSubscriptionSubjectResolver,
    private readonly mapper: BotSubscriptionMapper,
    @Inject(BOT_STALL_CHECKS) private readonly checks: BotStallChecksPort,
  ) {}

  async execute({
    subscriptionId,
    turn: checked,
    check,
    look,
    metadata,
  }: CheckStalledSessionCommand): Promise<void> {
    const subscription = await this.subscriptions.findForWake(subscriptionId);
    if (!subscription) return;
    const subject = await this.subjects.resolve(subscription);
    if (!subject) return;

    const { bot, ownerUserId, session } = subject;
    const task = session.latestTurn;
    const checkedAt = Time.now();
    const now = checkedAt.toEpochMilliseconds();
    const mark = activityMarkOf(session);
    const decision = checkFor(
      subscription.wakeSubject,
      checked,
      check,
      task,
      { closed: session.isResolved, place: session.place },
      readLook(look, mark, now),
    );
    if (decision.kind === 'skip' || !task) return;

    if (decision.kind === 'wake') {
      const minutes = look ? minutesSince(look.handedOffAt, checkedAt) : null;
      const wake = this.mapper.toCheckWake(subscription, session, task, decision.finding, minutes);
      const { turn, opening } = sessionWakeTurn(
        this.mapper.toWakeTurnProps(subscription, bot, ownerUserId),
        wake,
      );
      const queued = await this.turns.enqueueOnce(turn, opening, metadata.correlationId, null);
      if (queued.outcome === 'staged' || queued.outcome === 'waiting') {
        await this.stream.publish(bot.id, {
          type: 'turn',
          turnId: queued.turnId,
          status: 'queued',
        });
      }
    }
    if (decision.next) {
      const next = nextLookOf(look, mark, now);
      await this.checks.schedule(
        {
          subscriptionId,
          botId: bot.id,
          sessionId: session.id,
          turn: checked,
          check: check + 1,
          look: next.look,
        },
        checkedAt.add(Duration.milliseconds(next.delayMs)).toDate(),
        metadata.correlationId ?? null,
      );
    }
  }
}

/**
 * The whole minutes a task has run, to the nearest. Its hand-off is an instant
 * another process may have written, so only the wall clock can say; one set
 * back since then reads as no time at all, never as a negative one.
 */
function minutesSince(handedOffAt: number, now: Time): number {
  const age = now.since(Time.fromEpochMilliseconds(handedOffAt));
  return age.isNegative() ? 0 : Math.round(age.toMinutes());
}
