import { randomUUID } from 'node:crypto';
import { Inject } from '@nestjs/common';
import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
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
import {
  checkFor,
  isCurrentChain,
  type LookState,
  nextLookOf,
  readLook,
  sessionWakeTurn,
} from '../../domain/bot-subscription.policy';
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
    asked,
    look,
    metadata,
  }: CheckStalledSessionCommand): Promise<void> {
    // One chain of looks per subscription: a replaced one ends here, a stopped one stays stopped.
    if (!asked && !isCurrentChain(look, await this.subscriptions.lookChainOf(subscriptionId))) {
      return;
    }
    const subscription = await this.subscriptions.findForWake(subscriptionId);
    if (!subscription) return;
    const subject = await this.subjects.resolve(subscription);
    if (!subject) return;

    const { bot, ownerUserId, session } = subject;
    const task = session.latestTurn;
    const now = Date.now();
    const reading = readLook(look, session, now);
    const decision = checkFor(
      subscription.wakeSubject,
      checked,
      { number: check, asked },
      task,
      { closed: session.isResolved, place: session.place },
      reading,
    );
    if (decision.kind === 'skip' || !task) return this.stop(subscriptionId, look);

    if (decision.kind === 'wake') {
      const wake = this.mapper.toCheckWake(subscription, session, task, decision.finding);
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
    if (!decision.next) return this.stop(subscriptionId, look);
    if (!asked) {
      const chain = look?.chain ?? randomUUID();
      // A check queued before looks carried a chain starts one.
      if (!look) await this.subscriptions.startLookChain(subscriptionId, chain);
      const next = nextLookOf(look, reading, now, chain);
      await this.checks.schedule(
        {
          subscriptionId,
          botId: bot.id,
          sessionId: session.id,
          turn: checked,
          check: check + 1,
          look: next.look,
        },
        new Date(now + next.delayMs),
        metadata.correlationId ?? null,
      );
    }
  }

  /** The chain stopped: the subscription names none, so a session event that finds the task running starts one. */
  private async stop(subscriptionId: string, look: LookState | null): Promise<void> {
    if (look) await this.subscriptions.endLookChain(subscriptionId, look.chain);
  }
}
