import { Inject } from '@nestjs/common';
import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { Clock, Duration, Time } from '@oppenheimer/backend-core';
import type { BotWakeTurnsPort } from '../../../../application/turns/bot-wake-turns.port';
import { BOT_WAKE_TURNS } from '../../../../bots-chat.di-tokens';
import { wakeTurnOf } from '../../../../domain/turns/bot-wake-turn.factory';
import { checkWakeOf } from '../../application/subscriptions/bot-session-wake.factory';
import { BotSubscriptionSubjectResolver } from '../../application/subscriptions/bot-subscription-subject.resolver';
import type { BotSubscriptionRepositoryPort } from '../../database/bot-subscription.repository.port';
import {
  activityMarkOf,
  nextLookOf,
  readLook,
} from '../../domain/sessions/bot-session-look.policy';
import { checkFor, sessionWakeTurn } from '../../domain/subscriptions/bot-subscription.policy';
import type { BotStallChecksPort } from '../../infrastructure/bot-stall-checks.port';
import { BOT_STALL_CHECKS, BOT_SUBSCRIPTION_REPOSITORY } from '../../work.di-tokens';
import { CheckStalledSessionCommand } from './check-stalled-session.command';

/**
 * One check of a task a bot handed off: the session read again as the bot's
 * owner, held against what the last check saw (`readLook`), and `checkFor`
 * deciding. A task stuck short of every state that wakes the bot wakes it as a
 * stall, once per task; one that moved since the last check wakes it for a look
 * at its progress, which it ends with `nothing_to_report` when all is well; one
 * with nothing new runs no turn, until a day of it wakes the bot once to tell
 * the person and the looks stop. A live task's next check is staged after the
 * next gap (`nextLookOf`). Each wake is keyed by the subscription, the task and
 * what it is: a retried job tells the bot once, and the task's end still wakes
 * it. A subscription gone, or a session unreadable, is the wake path's to end.
 */
@CommandHandler(CheckStalledSessionCommand)
export class CheckStalledSessionCommandHandler
  implements ICommandHandler<CheckStalledSessionCommand, void>
{
  constructor(
    @Inject(BOT_SUBSCRIPTION_REPOSITORY)
    private readonly subscriptions: BotSubscriptionRepositoryPort,
    @Inject(BOT_WAKE_TURNS) private readonly turns: BotWakeTurnsPort,
    private readonly subjects: BotSubscriptionSubjectResolver,
    @Inject(BOT_STALL_CHECKS) private readonly checks: BotStallChecksPort,
    private readonly clock: Clock,
  ) {}

  async execute({
    subscriptionId,
    turn: checked,
    check,
    look,
    metadata,
  }: CheckStalledSessionCommand): Promise<void> {
    const found = await this.subscriptions.findForWake(subscriptionId);
    if (found.isNone()) return;
    const subscription = found.unwrap();
    const subject = await this.subjects.resolve(subscription);
    if (!subject) return;

    const { bot, ownerUserId, session } = subject;
    const task = session.latestTurn;
    const checkedAt = this.clock.now();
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
      const wake = checkWakeOf(subscription, session, task, decision.finding, minutes);
      const { turn, opening } = sessionWakeTurn(wakeTurnOf(subscription, bot, ownerUserId), wake);
      await this.turns.queue(turn, opening, metadata.correlationId);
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
