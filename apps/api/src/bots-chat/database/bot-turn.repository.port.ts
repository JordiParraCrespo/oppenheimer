import type { AccessScope } from '@oppenheimer/backend-authz';
import type { BotId, BotProvider, OrganizationId, UserId } from '@oppenheimer/shared';
import type { Option } from 'oxide.ts';
import type { BotGoalEntity } from '../domain/follow-ups/bot-goal.entity';
import type { HeartbeatView } from '../domain/follow-ups/bot-heartbeat.policy';
import type { BotLoopEntity } from '../domain/follow-ups/bot-loop.entity';
import type { BotMessageEntity } from '../domain/messages/bot-message.entity';
import type { BotChainState, BotChainVerdict } from '../domain/turns/bot-chain.policy';
import type { BotTurnContext, BotTurnEntity } from '../domain/turns/bot-turn.entity';

/**
 * How queuing a turn went: `staged` with its job, `waiting` for the bot's
 * turns before it, or `missing`, and nothing written, when the bot is gone.
 */
export type BotTurnQueueOutcome = 'staged' | 'waiting' | 'missing';

/** The same of a message a person sends, whose images may be claimed already. */
export type BotSentOutcome = BotTurnQueueOutcome | 'attachments_taken';

/** The same of a message that sets something, with what that replaced. */
export interface BotSettingQueued<Setting> {
  outcome: BotSentOutcome;
  replaced: Setting | null;
}

/** The same of a turn queued once: `turnId` is the one its key has. */
export interface BotTurnQueuedOnce {
  outcome: BotTurnQueueOutcome | 'existing' | 'busy';
  turnId: string;
}

export type BotContinuationOutcome = BotTurnQueueOutcome | 'existing' | 'lost';
export type BotLoopRunOutcome = BotTurnQueueOutcome | 'busy' | 'lost';
export type BotAnswerOutcome = BotTurnQueueOutcome | 'duplicate';
export type BotTurnClaimOutcome = 'claimed' | 'busy' | 'lost';
export type BotConversationClearOutcome = 'cleared' | 'busy' | 'missing';

/** How queuing a turn another bot asked for went. */
export type BotPeerEnqueueOutcome =
  | { outcome: BotTurnQueueOutcome }
  /** The chain's first turn is gone (its chat was cleared): nothing more is queued for it. */
  | { outcome: 'chain_gone' }
  | { outcome: 'refused'; refusal: string };

/** When a loop's run due now leaves the next: queued, or skipped because the last is busy. */
export interface BotLoopRunTimes {
  /** When the run after it is due; null for a self-paced loop, whose run says. */
  next: Date | null;
  /** When the run is tried again if the bot's last run of the loop is still queued or running. */
  whenBusy: Date;
}

/** A steer's message, now the running turn's (`takeSteers`). */
export interface BotSteerTaken {
  /** The queued turn it opened, now deleted. */
  turnId: string;
  messageId: string;
  text: string;
}

export interface BotTurnRepositoryPort {
  /**
   * Stores a sent message as a queued turn and its first message, under a
   * lock on the bot, and stages the turn's job when the bot has no other
   * turn queued or running. `missing` when the bot is gone. The images the
   * message carries are claimed in the same transaction; `attachments_taken`,
   * and nothing written, when one cannot be: another message carries it, it
   * is someone else's upload, or it is past the send window.
   */
  enqueue(
    turn: BotTurnEntity,
    message: BotMessageEntity,
    correlationId: string | null,
  ): Promise<BotSentOutcome>;

  /**
   * `enqueue` for a message that sets the bot's goal (`/goal <condition>`):
   * the goal is set in the same transaction as the turn and its job, so the
   * turn never runs, or ends, without the goal it set. Answers the goal it
   * replaced, whose waiting continuation the caller cancels; null when
   * nothing was written.
   */
  enqueueWithGoal(
    turn: BotTurnEntity,
    message: BotMessageEntity,
    goal: BotGoalEntity,
    correlationId: string | null,
  ): Promise<BotSettingQueued<BotGoalEntity>>;

  /**
   * `enqueue` for a message that sets the bot's loop (`/loop`), as
   * `enqueueWithGoal` is for a goal: the loop is set, and its first
   * scheduled run staged, in the transaction that queues the turn. Answers
   * the loop it replaced, whose waiting run the caller cancels.
   */
  enqueueWithLoop(
    turn: BotTurnEntity,
    message: BotMessageEntity,
    loop: BotLoopEntity,
    correlationId: string | null,
  ): Promise<BotSettingQueued<BotLoopEntity>>;

  /**
   * `enqueue` for a turn that must happen once, keyed by its `sourceKey`
   * (a routine's run): a key already queued answers that turn instead, so a
   * run dispatched twice queues one turn. With `busyPrefix`, a queued or
   * running turn of the bot whose key begins with it, other than this one,
   * answers `busy` and queues nothing. Both are read under the bot's lock, so
   * two dispatches cannot both miss what the other queued.
   */
  enqueueOnce(
    turn: BotTurnEntity,
    message: BotMessageEntity,
    correlationId: string | null,
    busyPrefix: string | null,
    /**
     * The most turns the turn's conversation may have been sent in the last
     * hour, counted under the bot's lock with the insert, so a burst of
     * wakes cannot all pass it; past it the outcome is `busy`.
     */
    perHour?: number,
  ): Promise<BotTurnQueuedOnce>;

  /**
   * `enqueue` for a goal's continuation, with the goal's
   * count claimed in the same transaction: `lost` when the goal was stopped,
   * ended or replaced, or another end claimed the count; `existing` when this
   * continuation was queued already.
   */
  enqueueContinuation(
    turn: BotTurnEntity,
    message: BotMessageEntity,
    correlationId: string | null,
    goal: BotGoalEntity,
    /** The owner's resume line, written with the claim; it claims a paused goal instead of a running one. */
    resumed?: BotMessageEntity | null,
  ): Promise<BotContinuationOutcome>;

  /**
   * A loop's run, due now, under the bot's lock: when a run of the loop is
   * still queued or running, nothing is queued and the run moves to `whenBusy`
   * (`busy`); otherwise the turn is queued, and the loop's count and its next
   * run are claimed in the same transaction, with that next run staged. `lost`
   * when the loop was stopped, ended or replaced, or moved, since it was
   * loaded.
   */
  enqueueLoopRun(
    turn: BotTurnEntity,
    message: BotMessageEntity,
    correlationId: string | null,
    loop: BotLoopEntity,
    times: BotLoopRunTimes,
  ): Promise<BotLoopRunOutcome>;

  /**
   * `enqueue` for a turn another bot's call queues: under a lock on its
   * chain's first turn, so two asks of one chain decide in turn, `decide`
   * reads what the chain holds and the turn is queued only when it allows.
   */
  enqueueFromBot(
    turn: BotTurnEntity,
    message: BotMessageEntity,
    correlationId: string | null,
    decide: (state: BotChainState) => BotChainVerdict,
  ): Promise<BotPeerEnqueueOutcome>;

  /**
   * `enqueue` for the answer to an ask. `duplicate`, and nothing written,
   * when that ask's answer is already queued (`UQ_bot_turn_answers`).
   */
  enqueueAnswer(
    turn: BotTurnEntity,
    message: BotMessageEntity,
    correlationId: string | null,
  ): Promise<BotAnswerOutcome>;

  findOne(scope: AccessScope, botId: BotId, turnId: string): Promise<Option<BotTurnEntity>>;
  /** The turn that holds a message now: a steer's is the running turn that took it. */
  findHolding(scope: AccessScope, botId: BotId, messageId: string): Promise<Option<BotTurnEntity>>;
  /** The worker's read: by id alone, the job carries nothing else it can trust. */
  findForRun(turnId: string): Promise<Option<BotTurnEntity>>;
  /** The bot's queued turns whose key begins with `prefix` (a goal's continuations, a loop's runs). */
  findQueuedBySourcePrefix(
    organizationId: OrganizationId,
    botId: BotId,
    prefix: string,
  ): Promise<BotTurnEntity[]>;
  /**
   * What the model's context held at the end of the bot's newest turn that
   * reported it, for the next turn to be told how full it is. None before any
   * turn reported one.
   */
  findLastContext(organizationId: OrganizationId, botId: BotId): Promise<Option<BotTurnContext>>;
  /**
   * The time zone of the newest message this person sent any of their bots
   * with one, no later than `until`. Only messages: a wake keeps the zone of
   * the turn that set it, which may be the UTC of one that had none.
   */
  findLastTimeZone(
    organizationId: OrganizationId,
    userId: UserId,
    until: Date,
  ): Promise<Option<string>>;
  /**
   * What a heartbeat's scheduled beat is decided on (`routineIsIdle`): when
   * the routine whose turns begin with `routinePrefix` last queued one, other
   * than this run's own (`ownSourceKey`, already queued when a dispatch is
   * retried), and when the bot last had a turn whose origin is not in
   * `HEARTBEAT_QUIET_ORIGINS`.
   */
  findHeartbeatView(
    organizationId: OrganizationId,
    botId: BotId,
    routinePrefix: string,
    ownSourceKey: string,
  ): Promise<HeartbeatView>;
  /**
   * The bot's last turn to end on the provider that reached it (spent a
   * token) or failed: what the provider last said of the account
   * (`bot-provider-hold.policy.ts`). A turn that ended without asking it
   * says nothing.
   */
  findLastOnProvider(
    organizationId: OrganizationId,
    botId: BotId,
    provider: BotProvider,
  ): Promise<Option<BotTurnEntity>>;
  /** These turns of a bot, and any still queued or running, oldest first. */
  findForConversation(
    scope: AccessScope,
    botId: BotId,
    turnIds: string[],
  ): Promise<BotTurnEntity[]>;

  /**
   * Moves a queued turn to running, conditioned on `queued`. `busy` when the
   * bot already runs one (`UQ_bot_turn_running`), `lost` when the turn moved.
   */
  claim(turn: BotTurnEntity): Promise<BotTurnClaimOutcome>;

  /**
   * Stores how it ended, conditioned on the status it was loaded in (on an
   * owner's channel turn, with whether its answer is held for the person's
   * next message: `heldForTurnId`), and stages the job of the bot's next
   * queued turn, under the same lock on
   * the bot `enqueue` takes, so a message sent meanwhile is never left
   * queued with no job; an ask also stages the job that queues its answer
   * on the asker. The bots' ledger counts the turn in the same transaction,
   * once: only the write that won counts it. Whether this write won. One that
   * throws can be passed again with the same turn: its events and the status it
   * is conditioned on are kept, and `heldForTurnId` is decided again.
   */
  finish(turn: BotTurnEntity, correlationId: string | null): Promise<boolean>;

  /**
   * Steer (`takesSteer`): under the bot's lock, every waiting steer of
   * the bot that `takes` allows, oldest first, moved into `running`: its
   * message onto the running turn after its last one, its queued
   * turn deleted (ended instead when it has a source key, so a channel's
   * message delivered twice stays one turn), in one transaction, so a Stop,
   * an edit or the worker that would run it sees it either waiting or gone. The message becomes the
   * running turn's newest, as of the take, until the transcript places it
   * where the turn delivered it. A steer whose message carries images stays
   * queued: the running turn would not read them.
   */
  takeSteers(
    running: BotTurnEntity,
    takes: (waiting: BotTurnEntity) => boolean,
  ): Promise<BotSteerTaken[]>;

  /**
   * The turn whose answer was held for this one (`heldForTurnId`, decided by
   * `finish`): the person's previous message, still unanswered when this one
   * came in.
   */
  findHeldFor(turn: BotTurnEntity): Promise<Option<BotTurnEntity>>;

  /** Stop on a running turn: the worker sees it and aborts. Whether it was still running. */
  requestCancel(turn: BotTurnEntity, now: Date): Promise<boolean>;
  /** The turn running in a conversation, if one is: what a Telegram `/stop` stops. */
  findRunningIn(
    organizationId: OrganizationId,
    conversationId: string,
  ): Promise<Option<BotTurnEntity>>;
  /** The bots with a turn queued or running, on the bots the scope may read: the sidebar's working bots. */
  findWorkingBotIds(scope: AccessScope): Promise<string[]>;
  /**
   * The bots whose last ended turn failed after the person last read the
   * chat (`bot."acknowledgedAt"`), on the bots the scope may read.
   */
  findBotIdsWithUnreadFailure(scope: AccessScope): Promise<string[]>;
  /** Whether Stop was pressed on this turn. */
  isCancelRequested(turnId: string): Promise<boolean>;

  /**
   * Clear history: the bot's turns, and the rest of its conversation through
   * `BotConversationRepositoryPort` on the same transaction, under the lock a
   * send takes. The bots' ledger keeps what it deletes that had not ended:
   * a card still waiting as `cleared`, and the goal that goes with the turn
   * that set it as ended `cleared`. `busy`, and nothing deleted,
   * while one of its turns is queued or running; `missing` when the bot is gone.
   */
  clearConversation(
    organizationId: OrganizationId,
    botId: BotId,
  ): Promise<BotConversationClearOutcome>;
}
