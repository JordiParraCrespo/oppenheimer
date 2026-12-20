import { randomUUID } from 'node:crypto';
import { Inject, Injectable, Logger } from '@nestjs/common';
import { CommandBus, QueryBus } from '@nestjs/cqrs';
import { RequestContextService } from '@oppenheimer/backend-ddd';
import { UnwatchSessionTerminalCommand } from '../../sessions/commands/unwatch-session-terminal/unwatch-session-terminal.command';
import {
  WatchSessionTerminalCommand,
  type WatchSessionTerminalResult,
} from '../../sessions/commands/watch-session-terminal/watch-session-terminal.command';
import type { WorkSessionEntity } from '../../sessions/domain/work-session.entity';
import { FindSessionQuery } from '../../sessions/queries/find-session/find-session.query';
import { BotSubscriptionMapper } from '../bot-subscription.mapper';
import { BOT_STALL_CHECKS, BOT_SUBSCRIPTION_REPOSITORY } from '../bots-chat.di-tokens';
import { WakeSubscribedBotCommand } from '../commands/wake-subscribed-bot/wake-subscribed-bot.command';
import type { BotSubscriptionRepositoryPort } from '../database/bot-subscription.repository.port';
import { promptText } from '../domain/bot-prompt-text.policy';
import { BotSubscriptionEntity } from '../domain/bot-subscription.entity';
import {
  BOT_STALL_CHECK_DELAY_MS,
  BOT_SUBSCRIPTIONS_PER_BOT,
  type BotWatchFrom,
  checkTurnOf,
  firstLookOf,
  followOptionsOf,
  LOOK_SLOTS,
  type SessionWatchOptions,
} from '../domain/bot-subscription.policy';
import type { BotStallChecksPort } from '../infrastructure/bot-stall-checks.port';
import { type BotToolCallContext, BotToolRefusal } from './bot-tool.factory';

/** What `start_session`, `send_to_session` and `answer_session` answer once the task they set going is followed. */
const HANDED_OFF = promptText('sessions/tools-watch.handed-off', LOOK_SLOTS);

/** What a tool that set a task going answers when the bot said `watch: false`. */
const NOT_FOLLOWED = promptText('sessions/tools-watch.not-followed');

/** What a watch came to: the subscription as stored, and the session as it stood. */
export interface SessionWatch {
  subscription: BotSubscriptionEntity;
  session: WorkSessionEntity;
}

/**
 * A bot starts following a session, from `start_session` or `watch_session`:
 * the session read as the owner, so a bot follows only what its owner may read,
 * and the subscription stored with the turn that made it, its scopes and its
 * zone. A task the bot hands off also gets its silent stall check.
 */
@Injectable()
export class BotSessionWatchResolver {
  private readonly logger = new Logger(BotSessionWatchResolver.name);

  constructor(
    @Inject(BOT_SUBSCRIPTION_REPOSITORY)
    private readonly subscriptions: BotSubscriptionRepositoryPort,
    @Inject(BOT_STALL_CHECKS) private readonly stallChecks: BotStallChecksPort,
    private readonly queries: QueryBus,
    private readonly commands: CommandBus,
    private readonly mapper: BotSubscriptionMapper,
  ) {}

  /**
   * Follows the task a bot just set going, for the answer of the tool that
   * did it: a session it started, from its first task (`start_session`), the
   * task its follow-up prompt opened, by number (`send_to_session`), or the
   * live task it unblocked (`answer_session`, `now`: the input it answered
   * counts as known, so only what follows wakes it), unless the bot said
   * `watch: false`. What it follows is `followOptionsOf`'s, and its looks
   * go to `checkTurnOf`'s task. The
   * task may already have ended or blocked by the time the watch is stored
   * (a launch that failed at once), and its event then found nobody, so the
   * wake is asked for once now: it reads the session and wakes the bot if
   * there is news, and does nothing otherwise. The work was set going
   * whatever happens here, so a watch that cannot be stored is said, never
   * thrown.
   */
  async follow(
    context: BotToolCallContext,
    sessionId: string,
    from: BotWatchFrom,
    watch = true,
  ): Promise<string> {
    if (!watch) return NOT_FOLLOWED;
    try {
      const { subscription, session } = await this.store(context, sessionId, (current) =>
        followOptionsOf(current, from),
      );
      // Its looks first, so the wake asked below finds them owed and starts none.
      const turn = checkTurnOf(subscription.watchedTurn, from, session.latestTurn);
      if (turn !== null) await this.stageLooks(subscription, session, turn);
      await this.commands.execute(
        new WakeSubscribedBotCommand({ subscriptionId: subscription.id }),
      );
      return HANDED_OFF;
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      return promptText('sessions/tools-watch.follow', { reason });
    }
  }

  /**
   * Owes a followed task its looks, as its one chain (`lookChainId`): the first check (the stall check),
   * `BOT_STALL_CHECK_DELAY_MS` from now, carrying the session's activity as
   * seen at the hand-off, so a check that finds nothing new runs no turn and
   * each stages the next (`nextLookOf`). A look at a time of the bot's own
   * is `check_back`'s. The watch is stored either way, and its wakes still
   * come, so a check that cannot be staged is logged, not said.
   */
  async stageLooks(
    subscription: BotSubscriptionEntity,
    session: WorkSessionEntity,
    turn: number,
  ): Promise<void> {
    const now = Date.now();
    // The newest chain is the subscription's: one staged before it ends at its next check.
    const chain = randomUUID();
    try {
      await this.subscriptions.startLookChain(subscription.id, chain);
      await this.stallChecks.schedule(
        {
          subscriptionId: subscription.id,
          botId: subscription.botId,
          sessionId: session.id,
          turn,
          check: 1,
          look: firstLookOf(session, now, chain),
        },
        new Date(now + BOT_STALL_CHECK_DELAY_MS),
        RequestContextService.getCorrelationId() ?? null,
      );
    } catch (error) {
      await this.subscriptions.endLookChain(subscription.id, chain).catch(() => undefined);
      this.logger.warn(
        { message: 'A stall check could not be staged', subscriptionId: subscription.id, turn },
        error instanceof Error ? error.stack : String(error),
      );
    }
  }

  /** Follows a session as the bot asked (`watch_session`): what it says replaces what it followed. */
  watch(
    context: BotToolCallContext,
    sessionId: string,
    options: SessionWatchOptions,
  ): Promise<SessionWatch> {
    return this.store(context, sessionId, () => options);
  }

  /** Stores the watch `choose` decides from the bot's current one of the session, if any. */
  private async store(
    context: BotToolCallContext,
    sessionId: string,
    choose: (current: BotSubscriptionEntity | null) => SessionWatchOptions,
  ): Promise<SessionWatch> {
    const session = await this.queries.execute<FindSessionQuery, WorkSessionEntity>(
      new FindSessionQuery({ scope: context.owner, sessionId }),
    );
    if (session.isResolved) {
      throw new BotToolRefusal(
        promptText('sessions/tools-watch.store-session-closed-there', { sessionId }),
      );
    }
    const existing = await this.subscriptions.findForBot(
      context.organizationId,
      context.botId,
      BOT_SUBSCRIPTIONS_PER_BOT,
    );
    const current = existing.find((subscription) => subscription.resourceId === sessionId);
    if (!current && existing.length >= BOT_SUBSCRIPTIONS_PER_BOT) {
      throw new BotToolRefusal(
        promptText('sessions/tools-watch.store-already-follow-sessions', {
          subscriptionsPerBot: String(BOT_SUBSCRIPTIONS_PER_BOT),
        }),
      );
    }
    const subscription = await this.subscriptions.subscribe(
      BotSubscriptionEntity.subscribe(
        this.mapper.toSubscribeProps(context, session, choose(current ?? null)),
      ),
    );
    return { subscription, session };
  }

  /**
   * Has the session's runner watch its terminal for `pattern` on behalf of this
   * subscription: the sessions module makes the watch and tells the host, and
   * the subscription names it. A pattern it replaces is removed. Answers what
   * the host could not take just now (`host_offline`, `not_supported`), which
   * the tool says.
   */
  async watchTerminal(
    context: BotToolCallContext,
    subscription: BotSubscriptionEntity,
    pattern: string,
  ): Promise<string[]> {
    const sessionId = subscription.resourceId;
    if (!sessionId) throw new BotToolRefusal(promptText('sessions/tools-watch.watch-terminal'));
    const made = await this.commands.execute<
      WatchSessionTerminalCommand,
      WatchSessionTerminalResult
    >(
      new WatchSessionTerminalCommand({
        scope: context.owner,
        sessionId,
        pattern,
      }),
    );
    const previous = await this.subscriptions.attachTerminalWatch(subscription.id, {
      id: made.watchId,
      pattern,
    });
    if (previous) await this.releaseWatch(subscription.organizationId, sessionId, previous);
    return made.hints;
  }

  /**
   * Removes the terminal watch a subscription that ended named, if it named
   * one. Best effort: a watch left behind only stops matching anybody, and
   * goes with its session.
   */
  async release(subscription: BotSubscriptionEntity): Promise<void> {
    const watch = subscription.terminalWatch;
    const sessionId = subscription.resourceId;
    if (watch && sessionId)
      await this.releaseWatch(subscription.organizationId, sessionId, watch.id);
  }

  private async releaseWatch(organizationId: string, sessionId: string, watchId: string) {
    await this.commands
      .execute(new UnwatchSessionTerminalCommand({ organizationId, sessionId, watchId }))
      .catch(() => undefined);
  }
}
