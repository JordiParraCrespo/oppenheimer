import { Inject, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import {
  type AccessScope,
  applyAccessScope,
  ScopedRepositoryBase,
} from '@oppenheimer/backend-authz';
import { Clock } from '@oppenheimer/backend-core';
import { OutboxService } from '@oppenheimer/backend-ddd';
import { uniqueViolationOf } from '@oppenheimer/backend-ddd/persistence';
import {
  BOT_ACTIVE_TURN_STATUSES,
  type BotProvider,
  type BotTurnLane,
  QUEUE_NAMES,
} from '@oppenheimer/shared';
import { None, type Option, Some } from 'oxide.ts';
import { type EntityManager, Repository } from 'typeorm';
import { BotResource } from '../../bots/bots.resource';
import { BotOrmEntity } from '../../bots/database/bot.orm-entity';
import { BOT_CONVERSATION_REPOSITORY } from '../bots-chat.di-tokens';
import { sendsAsItGoes } from '../domain/channels/bot-channel-turn.policy';
import type { BotGoalEntity } from '../domain/follow-ups/bot-goal.entity';
import { isSteerOlderThanGoal } from '../domain/follow-ups/bot-goal.policy';
import {
  HEARTBEAT_QUIET_ORIGINS,
  type HeartbeatView,
} from '../domain/follow-ups/bot-heartbeat.policy';
import type { BotLoopEntity } from '../domain/follow-ups/bot-loop.entity';
import { loopKeyPrefix } from '../domain/follow-ups/bot-loop.policy';
import type { BotMessageEntity } from '../domain/messages/bot-message.entity';
import type { BotChainState, BotChainVerdict } from '../domain/turns/bot-chain.policy';
import { turnLedgerEntry } from '../domain/turns/bot-ledger.policy';
import { heldBy } from '../domain/turns/bot-rate-limit.policy';
import {
  type BotTurnContext,
  type BotTurnEntity,
  ENDED_TURN_STATUSES,
} from '../domain/turns/bot-turn.entity';
import { type TurnEndDelivery, turnEndDeliveries } from '../domain/turns/bot-turn-end.policy';
import { claimAttachmentsWithin, claimShownWithin } from './bot-attachment.repository';
import type { BotConversationRepositoryPort } from './bot-conversation.repository.port';
import { clearConsoleChatWithin } from './bot-conversation-clear.repository';
import { BotGoalMapper } from './bot-goal.mapper';
import {
  claimContinuationWithin,
  findAskedGoalWithin,
  holdGoalWithin,
  owesGoalWithin,
  setGoalWithin,
} from './bot-goal.repository';
import { recordTurnWithin } from './bot-ledger.repository';
import { BotLoopMapper } from './bot-loop.mapper';
import {
  claimLoopWithin,
  owesLoopWithin,
  setLoopWithin,
  stageLoopRunWithin,
} from './bot-loop.repository';
import { BotMessageWriteRepository, ensureConsoleWithin } from './bot-message-write.repository';
import { BotTurnMapper } from './bot-turn.mapper';
import { BotTurnOrmEntity } from './bot-turn.orm-entity';
import type {
  BotLoopRunTimes,
  BotPeerEnqueueOutcome,
  BotSteerTaken,
  BotTurnRepositoryPort,
} from './bot-turn.repository.port';

/** The job that runs one turn; its payload is `{ turnId }`. */
export const RUN_BOT_TURN_JOB = 'run-bot-turn';

/** The job that queues an ask's answer on the bot that asked; its payload is `{ turnId }`, the asked turn. */
export const DELIVER_BOT_ANSWER_JOB = 'deliver-bot-answer';
/** Sends a channel turn's answer (Telegram, WhatsApp) to the chat its message came from. */
export const DELIVER_CHANNEL_REPLY_JOB = 'deliver-channel-reply';
/** Posts the answer of a turn an ask on GitHub opened, on the issue or pull request it was asked on. */
export const DELIVER_GITHUB_ANSWER_JOB = 'deliver-github-answer';
/**
 * The name the Telegram slice staged that job under. Outbox rows still in
 * flight on a deployment carry it, so the worker accepts it for one release.
 */
export const DELIVER_TELEGRAM_REPLY_JOB = 'deliver-telegram-reply';
/** The job each delivery a turn's end owes is staged as (`turnEndDeliveries`), and what its outbox row says. */
const TURN_END_JOBS: Readonly<
  Record<TurnEndDelivery, { name: string; reason: (turn: BotTurnEntity) => string }>
> = {
  channel_reply: {
    name: DELIVER_CHANNEL_REPLY_JOB,
    reason: (turn) => `answers a message on ${turn.origin}`,
  },
  github_answer: { name: DELIVER_GITHUB_ANSWER_JOB, reason: () => 'answers an ask on GitHub' },
  bot_answer: {
    name: DELIVER_BOT_ANSWER_JOB,
    reason: (turn) => `answers turn ${turn.askedByTurnId}`,
  },
};

/** A turn of a bot with a goal ended: the goal decides whether to go on. */
export const CONTINUE_BOT_GOAL_JOB = 'continue-bot-goal';
/** A run of a bot's loop ended: the loop decides whether it ends. */
export const FINISH_BOT_LOOP_RUN_JOB = 'finish-bot-loop-run';

/** The order lanes run in (`BOT_TURN_LANES`), as SQL over `bot_turn."lane"`. */
const LANE_ORDER = `CASE "lane" WHEN 'owner' THEN 0 WHEN 'bots' THEN 1 ELSE 2 END`;

/**
 * A steer a running turn took, as SQL over `bot_turn`: its message moved into
 * that turn, and it ended empty without ever running (`moveSteerWithin`).
 */
const takenSteer = (alias?: string): string => {
  const at = alias ? `${alias}.` : '';
  return `(${at}"steer" AND ${at}"startedAt" IS NULL AND ${at}"status" = 'completed')`;
};

/** The claim broke `UQ_bot_turn_running`: another turn of the bot is running. */
function isRunningTaken(error: unknown): boolean {
  return uniqueViolationOf(error) === 'UQ_bot_turn_running';
}

/**
 * One of the message's images could not be claimed (`claimAttachmentsWithin`):
 * thrown inside the enqueue's transaction, because a throw is what rolls the
 * turn and its message back, and caught outside it as `attachments_taken`.
 */
class AttachmentsTaken extends Error {}

/** The message's images, claimed for it as the turn's sender, at the send. */
function claimAttachmentsTo(
  manager: EntityManager,
  turn: BotTurnEntity,
  message: BotMessageEntity,
  now: Date,
): Promise<boolean> {
  if (message.attachments.length === 0) return Promise.resolve(true);
  if (!turn.requestedByUserId) return Promise.resolve(false);
  return claimAttachmentsWithin(manager, message, turn.requestedByUserId, now);
}

/**
 * The turns that say something of the account to `findLastOnProvider`
 * (`bot-provider-hold.policy.ts`): one that failed, or one that reached the
 * provider and spent a token. A turn that ended without asking it (a held
 * wake, one with nowhere to answer) says nothing, and must not hide the
 * refusal before it.
 */
const SPOKE_FOR_THE_ACCOUNT =
  "(turn.status = 'failed' OR turn.inputTokens + turn.outputTokens > 0)";

@Injectable()
export class BotTurnRepository
  extends ScopedRepositoryBase<BotTurnOrmEntity>
  implements BotTurnRepositoryPort
{
  protected readonly resource = BotResource;
  protected readonly alias = 'turn';

  constructor(
    @InjectRepository(BotTurnOrmEntity)
    protected readonly repository: Repository<BotTurnOrmEntity>,
    private readonly outbox: OutboxService,
    private readonly mapper: BotTurnMapper,
    private readonly messages: BotMessageWriteRepository,
    @Inject(BOT_CONVERSATION_REPOSITORY)
    private readonly conversations: BotConversationRepositoryPort,
    private readonly goals: BotGoalMapper,
    private readonly loops: BotLoopMapper,
    private readonly clock: Clock,
  ) {
    super();
  }

  async enqueue(
    turn: BotTurnEntity,
    message: BotMessageEntity,
    correlationId: string | null,
  ): Promise<'staged' | 'waiting' | 'missing' | 'attachments_taken'> {
    return (await this.enqueueSetting(turn, message, correlationId, async () => null)).outcome;
  }

  enqueueWithGoal(
    turn: BotTurnEntity,
    message: BotMessageEntity,
    goal: BotGoalEntity,
    correlationId: string | null,
  ): Promise<{
    outcome: 'staged' | 'waiting' | 'missing' | 'attachments_taken';
    replaced: BotGoalEntity | null;
  }> {
    return this.enqueueSetting(turn, message, correlationId, (manager) =>
      setGoalWithin(manager, this.goals, goal),
    );
  }

  enqueueWithLoop(
    turn: BotTurnEntity,
    message: BotMessageEntity,
    loop: BotLoopEntity,
    correlationId: string | null,
  ): Promise<{
    outcome: 'staged' | 'waiting' | 'missing' | 'attachments_taken';
    replaced: BotLoopEntity | null;
  }> {
    return this.enqueueSetting(turn, message, correlationId, (manager) =>
      setLoopWithin(this.outbox, manager, this.loops, loop, correlationId),
    );
  }

  /**
   * A sent message's turn, and what it sets when it sets something (a goal,
   * a loop), in one transaction; answers what that replaced.
   */
  private async enqueueSetting<Replaced>(
    turn: BotTurnEntity,
    message: BotMessageEntity,
    correlationId: string | null,
    settle: (manager: EntityManager) => Promise<Replaced | null>,
  ): Promise<{
    outcome: 'staged' | 'waiting' | 'missing' | 'attachments_taken';
    replaced: Replaced | null;
  }> {
    try {
      return await this.outbox.transaction(async (manager) => {
        const outcome = await enqueueWithin(
          manager,
          this.outbox,
          this.mapper,
          this.messages,
          turn,
          message,
          correlationId,
        );
        if (outcome === 'missing') return { outcome, replaced: null };
        if (!(await claimAttachmentsTo(manager, turn, message, this.clock.now().toDate())))
          throw new AttachmentsTaken();
        return { outcome, replaced: await settle(manager) };
      });
    } catch (error) {
      if (error instanceof AttachmentsTaken) {
        return { outcome: 'attachments_taken' as const, replaced: null };
      }
      throw error;
    }
  }

  enqueueOnce(
    turn: BotTurnEntity,
    message: BotMessageEntity,
    correlationId: string | null,
    busyPrefix: string | null,
    perHour?: number,
  ): Promise<{ outcome: 'staged' | 'waiting' | 'existing' | 'busy' | 'missing'; turnId: string }> {
    if (!turn.sourceKey) throw new Error('A turn queued once carries its source key');
    return this.outbox.transaction(async (manager) => {
      if (!(await lockBot(manager, turn))) return { outcome: 'missing' as const, turnId: turn.id };
      // UQ_bot_turn_source; read under the bot's lock, so two dispatches of one
      // run cannot both miss it.
      const [existing]: { id: string }[] = await manager.query(
        `SELECT id FROM bot_turn WHERE "botId" = $1 AND "sourceKey" = $2`,
        [turn.botId, turn.sourceKey],
      );
      if (existing) return { outcome: 'existing' as const, turnId: existing.id };
      if (busyPrefix !== null) {
        // IDX_bot_turn_active: a bot's queued and running turns are a handful.
        const [active]: unknown[] = await manager.query(
          `SELECT 1 FROM bot_turn
            WHERE "organizationId" = $1 AND "botId" = $2 AND "status" IN ('queued', 'running')
              AND starts_with("sourceKey", $3)
            LIMIT 1`,
          [turn.organizationId, turn.botId, busyPrefix],
        );
        if (active) return { outcome: 'busy' as const, turnId: turn.id };
      }
      if (perHour !== undefined) {
        // IDX_bot_turn_bot, from an hour ago: a conversation's turns are all its
        // bot's, and IDX_bot_turn_conversation would read every one it ever had.
        const [{ sent }]: { sent: number }[] = await manager.query(
          `SELECT count(*)::int AS sent FROM bot_turn
            WHERE "organizationId" = $1 AND "botId" = $3 AND "conversationId" = $2
              AND "createdAt" >= now() - interval '1 hour'`,
          [turn.organizationId, turn.conversationId, turn.botId],
        );
        if (sent >= perHour) return { outcome: 'busy' as const, turnId: turn.id };
      }
      const outcome = await enqueueLocked(
        manager,
        this.outbox,
        this.mapper,
        this.messages,
        turn,
        message,
        correlationId,
      );
      // A channel message's images (Slack's) were stored as the owner's uploads just before.
      if (!(await claimAttachmentsTo(manager, turn, message, this.clock.now().toDate())))
        throw new AttachmentsTaken();
      return { outcome, turnId: turn.id };
    });
  }

  enqueueContinuation(
    turn: BotTurnEntity,
    message: BotMessageEntity,
    correlationId: string | null,
    goal: BotGoalEntity,
    /** The owner's resume line, written with the claim; it claims a paused goal instead of a running one. */
    resumed?: BotMessageEntity | null,
  ): Promise<'staged' | 'waiting' | 'existing' | 'lost' | 'missing'> {
    return this.outbox.transaction(async (manager) => {
      if (!(await lockBot(manager, turn))) return 'missing';
      // UQ_bot_turn_source: this continuation was queued, and counted, already.
      const [existing]: unknown[] = await manager.query(
        `SELECT 1 FROM bot_turn WHERE "botId" = $1 AND "sourceKey" = $2`,
        [turn.botId, turn.sourceKey],
      );
      if (existing) return 'existing';
      // The goal's count and its turn commit together, or neither does.
      if (!(await claimContinuationWithin(manager, this.goals, goal, Boolean(resumed)))) {
        return 'lost';
      }
      if (resumed) await this.messages.insertWithin(manager, resumed);
      return enqueueLocked(
        manager,
        this.outbox,
        this.mapper,
        this.messages,
        turn,
        message,
        correlationId,
      );
    });
  }

  enqueueLoopRun(
    turn: BotTurnEntity,
    message: BotMessageEntity,
    correlationId: string | null,
    loop: BotLoopEntity,
    times: BotLoopRunTimes,
  ): Promise<'staged' | 'waiting' | 'busy' | 'lost' | 'missing'> {
    return this.outbox.transaction(async (manager) => {
      if (!(await lockBot(manager, turn))) return 'missing';
      // IDX_bot_turn_active: a bot's queued and running turns are a handful.
      const [busy]: unknown[] = await manager.query(
        `SELECT 1 FROM bot_turn
          WHERE "organizationId" = $1 AND "botId" = $2 AND "status" IN ('queued', 'running')
            AND (starts_with("sourceKey", $3) OR id = $4)
          LIMIT 1`,
        [turn.organizationId, turn.botId, loopKeyPrefix(loop.id), loop.originTurnId],
      );
      if (busy) {
        // The run is not queued: it moves, and its count stays for the run that is.
        loop.moveNext(times.whenBusy);
        if (!(await claimLoopWithin(manager, loop))) return 'lost';
        await stageLoopRunWithin(this.outbox, manager, loop, correlationId);
        return 'busy';
      }
      // The loop's count and its turn commit together, or neither does.
      loop.ran(times.next);
      if (!(await claimLoopWithin(manager, loop))) return 'lost';
      await stageLoopRunWithin(this.outbox, manager, loop, correlationId);
      return enqueueLocked(
        manager,
        this.outbox,
        this.mapper,
        this.messages,
        turn,
        message,
        correlationId,
      );
    });
  }

  enqueueFromBot(
    turn: BotTurnEntity,
    message: BotMessageEntity,
    correlationId: string | null,
    decide: (state: BotChainState) => BotChainVerdict,
  ): Promise<BotPeerEnqueueOutcome> {
    const chainId = turn.chainId;
    if (!chainId) throw new Error('A turn a bot queues belongs to a chain');
    return this.outbox.transaction(async (manager) => {
      // The chain's lock: two asks of one chain decide one after the other.
      const root: unknown[] = await manager.query(
        `SELECT id FROM bot_turn WHERE "organizationId" = $1 AND id = $2 FOR NO KEY UPDATE`,
        [turn.organizationId, chainId],
      );
      if (root.length === 0) return { outcome: 'chain_gone' };
      const verdict = decide(await chainStateWithin(manager, turn.organizationId, chainId));
      if (!verdict.allowed) return { outcome: 'refused', refusal: verdict.refusal };
      const queued = await enqueueWithin(
        manager,
        this.outbox,
        this.mapper,
        this.messages,
        turn,
        message,
        correlationId,
      );
      // The images the sending bot passed on, copied as this bot's own
      // (`BotPeerImagesResolver`), carried by the message just inserted.
      if (queued !== 'missing') await claimShownWithin(manager, message);
      return { outcome: queued };
    });
  }

  async enqueueAnswer(
    turn: BotTurnEntity,
    message: BotMessageEntity,
    correlationId: string | null,
  ): Promise<'staged' | 'waiting' | 'missing' | 'duplicate'> {
    try {
      return await this.outbox.transaction((manager) =>
        enqueueWithin(
          manager,
          this.outbox,
          this.mapper,
          this.messages,
          turn,
          message,
          correlationId,
        ),
      );
    } catch (error) {
      if (uniqueViolationOf(error) === 'UQ_bot_turn_answers') return 'duplicate';
      throw error;
    }
  }

  async findOne(scope: AccessScope, botId: string, turnId: string): Promise<Option<BotTurnEntity>> {
    const record = await this.scopedQuery(scope)
      .andWhere('turn.botId = :botId AND turn.id = :turnId', { botId, turnId })
      .getOne();
    return record ? Some(this.mapper.toDomain(record)) : None;
  }

  async findHolding(
    scope: AccessScope,
    botId: string,
    messageId: string,
  ): Promise<Option<BotTurnEntity>> {
    // PK_bot_message, then PK_bot_turn.
    const record = await this.scopedQuery(scope)
      .andWhere('turn.botId = :botId', { botId })
      .andWhere(
        `turn.id = (SELECT m."turnId" FROM bot_message m WHERE m."organizationId" = turn."organizationId" AND m.id = :messageId)`,
        { messageId },
      )
      .getOne();
    return record ? Some(this.mapper.toDomain(record)) : None;
  }

  async findForRun(turnId: string): Promise<Option<BotTurnEntity>> {
    const record = await this.repository.findOne({ where: { id: turnId } });
    return record ? Some(this.mapper.toDomain(record)) : None;
  }

  async findQueuedBySourcePrefix(
    organizationId: string,
    botId: string,
    prefix: string,
  ): Promise<BotTurnEntity[]> {
    // IDX_bot_turn_bot narrows to the bot; its queued turns are a handful.
    const records = await this.repository
      .createQueryBuilder('turn')
      .where('turn.organizationId = :organizationId AND turn.botId = :botId', {
        organizationId,
        botId,
      })
      .andWhere(`turn.status = 'queued' AND starts_with(turn."sourceKey", :prefix)`, { prefix })
      .getMany();
    return records.map((record) => this.mapper.toDomain(record));
  }

  async findLastContext(organizationId: string, botId: string): Promise<BotTurnContext | null> {
    // IDX_bot_turn_bot, read backwards from the newest turn to the first that
    // has a context. `getOne` sends no LIMIT of its own.
    const record = await this.repository
      .createQueryBuilder('turn')
      .where('turn.organizationId = :organizationId AND turn.botId = :botId', {
        organizationId,
        botId,
      })
      .andWhere('turn.contextTokens IS NOT NULL')
      .orderBy('turn.createdAt', 'DESC')
      .addOrderBy('turn.id', 'DESC')
      .limit(1)
      .getOne();
    return record ? this.mapper.toDomain(record).context : null;
  }

  async findLastTimeZone(
    organizationId: string,
    userId: string,
    until: Date,
  ): Promise<string | null> {
    // One person's turns, through IDX_bot_turn_requested_by.
    const record = await this.repository
      .createQueryBuilder('turn')
      .select(['turn.id', 'turn.timeZone'])
      .where('turn.organizationId = :organizationId AND turn.requestedByUserId = :userId', {
        organizationId,
        userId,
      })
      .andWhere(`turn.origin = 'message' AND turn.lane = 'owner'`)
      .andWhere('turn.timeZone IS NOT NULL')
      .andWhere('turn.createdAt <= :until', { until })
      .orderBy('turn.createdAt', 'DESC')
      .addOrderBy('turn.id', 'DESC')
      .limit(1)
      .getOne();
    return record?.timeZone ?? null;
  }

  async findHeartbeatView(
    organizationId: string,
    botId: string,
    routinePrefix: string,
    ownSourceKey: string,
  ): Promise<HeartbeatView> {
    // Each subquery is served by IDX_bot_turn_bot, read backwards from the newest turn.
    const [row]: { lastBeatAt: Date | null; lastActivityAt: Date | null }[] =
      await this.repository.query(
        `SELECT
           (SELECT "createdAt" FROM bot_turn
             WHERE "organizationId" = $1 AND "botId" = $2 AND starts_with("sourceKey", $3)
               AND "sourceKey" <> $4
             ORDER BY "createdAt" DESC LIMIT 1) AS "lastBeatAt",
           (SELECT "createdAt" FROM bot_turn
             WHERE "organizationId" = $1 AND "botId" = $2 AND origin <> ALL($5::varchar[])
             ORDER BY "createdAt" DESC LIMIT 1) AS "lastActivityAt"`,
        [organizationId, botId, routinePrefix, ownSourceKey, [...HEARTBEAT_QUIET_ORIGINS]],
      );
    return { lastBeatAt: row?.lastBeatAt ?? null, lastActivityAt: row?.lastActivityAt ?? null };
  }

  async findLastOnProvider(
    organizationId: string,
    botId: string,
    provider: BotProvider,
  ): Promise<BotTurnEntity | null> {
    // IDX_bot_turn_ended, read backwards to the first match: an ended turn
    // always has `endedAt`, and saying so is what lets the partial index serve.
    const record = await this.repository
      .createQueryBuilder('turn')
      .where('turn.organizationId = :organizationId AND turn.botId = :botId', {
        organizationId,
        botId,
      })
      .andWhere('turn.provider = :provider', { provider })
      .andWhere('turn.status IN (:...ended)', { ended: ENDED_TURN_STATUSES })
      .andWhere('turn.endedAt IS NOT NULL')
      .andWhere(SPOKE_FOR_THE_ACCOUNT)
      // By when it ended, not when it was sent: lanes run a later message
      // before an earlier background turn.
      .orderBy('turn.endedAt', 'DESC')
      .addOrderBy('turn.id', 'DESC')
      .limit(1)
      .getOne();
    return record ? this.mapper.toDomain(record) : null;
  }

  async findForConversation(
    scope: AccessScope,
    botId: string,
    turnIds: string[],
  ): Promise<BotTurnEntity[]> {
    // IDX_bot_turn_bot, and IDX_bot_turn_active for the second half: the
    // console chat's turns, whose conversation is the bot's id.
    const records = await this.scopedQuery(scope)
      .andWhere('turn.botId = :botId AND turn.conversationId = :botId', { botId })
      .andWhere('(turn.id = ANY(:turnIds) OR turn.status IN (:...active))', {
        turnIds,
        active: BOT_ACTIVE_TURN_STATUSES,
      })
      .orderBy('turn.createdAt', 'ASC')
      .addOrderBy('turn.id', 'ASC')
      .getMany();
    return records.map((record) => this.mapper.toDomain(record));
  }

  async claim(turn: BotTurnEntity): Promise<'claimed' | 'busy' | 'lost'> {
    try {
      const result = await this.repository
        .createQueryBuilder()
        .update(BotTurnOrmEntity)
        .set({ status: turn.status, startedAt: turn.startedAt })
        .where('id = :id AND "status" = :at', { id: turn.id, at: turn.statusAtLoad })
        .execute();
      if (result.affected !== 1) return 'lost';
      turn.markPersisted();
      return 'claimed';
    } catch (error) {
      if (isRunningTaken(error)) return 'busy';
      throw error;
    }
  }

  finish(turn: BotTurnEntity, correlationId: string | null): Promise<boolean> {
    // The stored shape of what the turn ended with is the mapper's.
    const record = this.mapper.toPersistence(turn);
    return this.outbox.transaction(async (manager) => {
      // The same lock a send takes, first: a send either commits before this
      // looks for the next queued turn, or counts this one as ended.
      await lockBot(manager, turn);
      const result = await manager
        .createQueryBuilder()
        .update(BotTurnOrmEntity)
        .set({
          status: turn.status,
          error: turn.error,
          failure: turn.failure,
          inputTokens: turn.inputTokens,
          outputTokens: turn.outputTokens,
          cacheReadTokens: turn.cacheReadTokens,
          cacheWriteTokens: turn.cacheWriteTokens,
          contextTokens: record.contextTokens,
          contextWindow: record.contextWindow,
          planLimits: record.planLimits,
          endedAt: turn.endedAt,
        })
        .where('id = :id AND "status" = :at', { id: turn.id, at: turn.statusAtLoad })
        .execute();
      if (result.affected !== 1) return false;
      turn.markPersisted();
      const now = this.clock.now().toDate();
      // The ledger counts the turn with its end, once: only the write that won gets here.
      await recordTurnWithin(manager, turnLedgerEntry(turn, now));
      if (sendsAsItGoes(turn)) await holdReplyWithin(manager, turn);
      await this.outbox.stageEvents(manager, turn.domainEvents);
      turn.clearEvents();
      await stageNext(this.outbox, manager, turn, correlationId);
      await this.outbox.stageJobs(
        manager,
        turnEndDeliveries(turn).map((delivery) => ({
          queue: QUEUE_NAMES.BOT_TURNS,
          jobName: TURN_END_JOBS[delivery].name,
          payload: { turnId: turn.id },
          reason: `bot ${turn.botId}: turn ${turn.id} ${TURN_END_JOBS[delivery].reason(turn)}`,
          aggregateId: turn.id,
          correlationId,
        })),
      );
      // A loop's own run owes it a decision too: whether it ends.
      if (await owesLoopWithin(manager, turn)) {
        await this.outbox.stageJob(manager, {
          queue: QUEUE_NAMES.BOT_TURNS,
          jobName: FINISH_BOT_LOOP_RUN_JOB,
          payload: { turnId: turn.id },
          reason: `bot ${turn.botId}: turn ${turn.id} was a run of its loop`,
          aggregateId: turn.id,
          correlationId,
        });
      }
      await stageGoalDecisionWithin(this.outbox, manager, this.goals, turn, now, correlationId);
      return true;
    });
  }

  async takeSteers(
    running: BotTurnEntity,
    takes: (waiting: BotTurnEntity) => boolean,
  ): Promise<BotSteerTaken[]> {
    // Asked at every tool call: a read without the lock first, since most find none.
    // IDX_bot_turn_active.
    const waiting: unknown[] = await this.repository.query(
      `SELECT 1 FROM bot_turn
        WHERE "organizationId" = $1 AND "botId" = $2 AND "status" = 'queued' AND "steer"
        LIMIT 1`,
      [running.organizationId, running.botId],
    );
    if (waiting.length === 0) return [];
    return this.outbox.transaction(async (manager) => {
      // The lock a send, a Stop of a queued turn and a turn's end take.
      if (!(await lockBot(manager, running))) return [];
      // IDX_bot_turn_active: a bot's queued turns are a handful.
      const records = await manager
        .getRepository(BotTurnOrmEntity)
        .createQueryBuilder('turn')
        .where('turn.organizationId = :organizationId AND turn.botId = :botId', {
          organizationId: running.organizationId,
          botId: running.botId,
        })
        .andWhere(`turn.status = 'queued' AND turn.steer`)
        .orderBy('turn.createdAt', 'ASC')
        .addOrderBy('turn.id', 'ASC')
        .getMany();
      const taken: BotSteerTaken[] = [];
      const goal = await findAskedGoalWithin(manager, running);
      const waiting = records
        .map((record) => this.mapper.toDomain(record))
        .filter((steer) => takes(steer) && !isSteerOlderThanGoal(goal, running, steer));
      for (const steer of waiting) {
        const moved = await moveSteerWithin(manager, running, steer);
        if (moved) taken.push(moved);
      }
      return taken;
    });
  }

  async findHeldFor(turn: BotTurnEntity): Promise<BotTurnEntity | null> {
    // UQ_bot_turn_held_for.
    const record = await this.repository.findOneBy({
      organizationId: turn.organizationId,
      heldForTurnId: turn.id,
    });
    return record ? this.mapper.toDomain(record) : null;
  }

  async findRunningIn(
    organizationId: string,
    conversationId: string,
  ): Promise<BotTurnEntity | null> {
    // IDX_bot_turn_conversation.
    const record = await this.repository.findOneBy({
      organizationId,
      conversationId,
      status: 'running',
    });
    return record ? this.mapper.toDomain(record) : null;
  }

  async findWorkingBotIds(scope: AccessScope): Promise<string[]> {
    // IDX_bot_turn_active: a workspace's queued and running turns are a handful per bot.
    const rows: { botId: string }[] = await this.scopedQuery(scope)
      .select('turn.botId', 'botId')
      .distinct(true)
      .andWhere('turn.status IN (:...active)', { active: BOT_ACTIVE_TURN_STATUSES })
      .getRawMany();
    return rows.map((row) => row.botId);
  }

  async findBotIdsWithUnreadFailure(scope: AccessScope): Promise<string[]> {
    // From the workspace's bots (a handful), each one's last ended turn through
    // IDX_bot_turn_ended: never the turns' history.
    const rows: { botId: string }[] = await applyAccessScope(
      this.repository.manager.createQueryBuilder(BotOrmEntity, 'bot'),
      BotResource,
      scope,
    )
      .select('bot.id', 'botId')
      .andWhere(
        `EXISTS (SELECT 1 FROM (
           SELECT last.status, last."endedAt" FROM bot_turn last
            WHERE last."organizationId" = bot."organizationId" AND last."botId" = bot.id
              AND last."endedAt" IS NOT NULL
            ORDER BY last."endedAt" DESC LIMIT 1) latest
          WHERE latest.status = 'failed'
            AND (bot."acknowledgedAt" IS NULL OR latest."endedAt" > bot."acknowledgedAt"))`,
      )
      .getRawMany();
    return rows.map((row) => row.botId);
  }

  async requestCancel(turn: BotTurnEntity, now: Date): Promise<boolean> {
    const result = await this.repository
      .createQueryBuilder()
      .update(BotTurnOrmEntity)
      .set({ cancelRequestedAt: now })
      .where('id = :id AND "status" = :running', { id: turn.id, running: 'running' })
      .execute();
    return result.affected === 1;
  }

  async isCancelRequested(turnId: string): Promise<boolean> {
    const record = await this.repository.findOne({
      where: { id: turnId },
      select: { id: true, cancelRequestedAt: true },
    });
    return Boolean(record?.cancelRequestedAt);
  }

  clearConversation(
    organizationId: string,
    botId: string,
  ): Promise<'cleared' | 'busy' | 'missing'> {
    return this.outbox.transaction(async (manager) => {
      // The lock a send takes: no turn can be queued between the check and the deletes.
      if (!(await lockBot(manager, { organizationId, botId }))) return 'missing';
      // IDX_bot_turn_active, the console chat's turns only (its
      // conversation's id is the bot's): a channel's chat is not cleared here.
      const [{ active }]: { active: number }[] = await manager.query(
        `SELECT count(*)::int AS active FROM bot_turn
          WHERE "organizationId" = $1 AND "botId" = $2 AND "conversationId" = $2
            AND "status" IN ('queued', 'running')`,
        [organizationId, botId],
      );
      if (active > 0) return 'busy';
      await clearConsoleChatWithin(manager, this.conversations, organizationId, botId);
      return 'cleared';
    });
  }
}

/**
 * `enqueue` in the caller's transaction: the turn and its opening message
 * under the lock on the bot, its job staged when nothing else of the bot's
 * is queued or running. A decision's turn is queued this way in the same
 * transaction as the decision.
 */
export async function enqueueWithin(
  manager: EntityManager,
  outbox: OutboxService,
  turns: BotTurnMapper,
  messages: BotMessageWriteRepository,
  turn: BotTurnEntity,
  message: BotMessageEntity,
  correlationId: string | null,
): Promise<'staged' | 'waiting' | 'missing'> {
  if (!(await lockBot(manager, turn))) return 'missing';
  return enqueueLocked(manager, outbox, turns, messages, turn, message, correlationId);
}

/**
 * A goal's own turn owes it a decision, staged with the end that owes it. A
 * turn a system's rate limit stopped (`heldBy`) holds it until the limit
 * ends, and holds the goal, so the chat says it waits: a continuation sooner
 * would only meet the limit again, and spend one of the goal's turns doing it.
 */
async function stageGoalDecisionWithin(
  outbox: OutboxService,
  manager: EntityManager,
  goals: BotGoalMapper,
  turn: BotTurnEntity,
  now: Date,
  correlationId: string | null,
): Promise<void> {
  if (!(await owesGoalWithin(manager, turn))) return;
  const held = heldBy(turn.limitAtEnd, now);
  if (held) await holdGoalWithin(manager, goals, turn, held);
  await outbox.stageJob(manager, {
    queue: QUEUE_NAMES.BOT_TURNS,
    jobName: CONTINUE_BOT_GOAL_JOB,
    payload: { turnId: turn.id },
    reason: held
      ? `bot ${turn.botId}: turn ${turn.id} ended with a goal open, rate limited until ${held.resetAt.toISOString()}`
      : `bot ${turn.botId}: turn ${turn.id} ended with a goal open`,
    aggregateId: turn.id,
    correlationId,
    ...(held && { availableAt: held.resetAt }),
  });
}

/** `enqueueWithin` once the bot is locked. */
export async function enqueueLocked(
  manager: EntityManager,
  outbox: OutboxService,
  turns: BotTurnMapper,
  messages: BotMessageWriteRepository,
  turn: BotTurnEntity,
  message: BotMessageEntity,
  correlationId: string | null,
): Promise<'staged' | 'waiting'> {
  // IDX_bot_turn_active.
  const [{ active }]: { active: number }[] = await manager.query(
    `SELECT count(*)::int AS active FROM bot_turn
      WHERE "organizationId" = $1 AND "botId" = $2 AND "status" IN ('queued', 'running')`,
    [turn.organizationId, turn.botId],
  );
  await ensureConsoleWithin(manager, turn);
  await manager.getRepository(BotTurnOrmEntity).insert(turns.toPersistence(turn));
  await messages.insertWithin(manager, message);
  await outbox.stageEvents(manager, turn.domainEvents);
  turn.clearEvents();
  if (active > 0) return 'waiting';
  await stageRun(outbox, manager, turn.botId, turn.id, turn.lane, correlationId);
  return 'staged';
}

/**
 * One steer moved into the running turn, in one statement under the caller's
 * lock on the bot: its message becomes the turn's newest (after the turn's
 * last stored position, as of now), so a worker that dies before the
 * transcript places it still reads it in order, and its queued turn is
 * deleted. A queued turn with a source key (a channel's message) is ended
 * instead, empty, so its key still makes a delivery twice of that message
 * one turn (`UQ_bot_turn_source`). Null, and nothing written, when the turn
 * is no longer queued or its message carries images.
 */
async function moveSteerWithin(
  manager: EntityManager,
  running: Pick<BotTurnEntity, 'organizationId' | 'id'>,
  steer: Pick<BotTurnEntity, 'id'>,
): Promise<BotSteerTaken | null> {
  // IDX_bot_message_turn for the move and the turn's last position; PK_bot_turn
  // for the delete, whose cascade finds the message gone from the steer's turn.
  const [moved]: { id: string; content: string }[] = await manager.query(
    `WITH moved AS (
       UPDATE bot_message SET "turnId" = $3, "createdAt" = now(),
              "position" = (SELECT coalesce(max(m."position"), 0) + 1 FROM bot_message m
                             WHERE m."organizationId" = $1 AND m."turnId" = $3)
        WHERE "organizationId" = $1 AND "turnId" = $2 AND "role" = 'user'
          AND "attachments" = '[]'::jsonb
          AND EXISTS (SELECT 1 FROM bot_turn t
                       WHERE t."organizationId" = $1 AND t.id = $2 AND t."status" = 'queued')
        RETURNING id, content
     ), gone AS (
       DELETE FROM bot_turn
        WHERE "organizationId" = $1 AND id = $2 AND "sourceKey" IS NULL
          AND EXISTS (SELECT 1 FROM moved)
     ), kept AS (
       UPDATE bot_turn SET "status" = 'completed', "endedAt" = now()
        WHERE "organizationId" = $1 AND id = $2 AND "sourceKey" IS NOT NULL
          AND EXISTS (SELECT 1 FROM moved)
     )
     SELECT id, content FROM moved`,
    [running.organizationId, steer.id, running.id],
  );
  return moved ? { turnId: steer.id, messageId: moved.id, text: moved.content } : null;
}

/**
 * Holds an owner's channel turn's answer back, as it ends, when the person's
 * next message in its conversation is words the turn never took: a steer
 * still queued, whose own turn's end (or Stop) will release it. Under the caller's
 * lock on the bot, which queuing a message takes too, so every message sent
 * before the end is in view and none after it. The next message is the
 * person's first turn after this one past the steers it took
 * (`takenSteer`); a voice note, an image or a quoted reply there is no
 * steer, and holds nothing. The decision is stored, so the delivery and the
 * next turn read the same one however late either runs.
 */
async function holdReplyWithin(manager: EntityManager, turn: BotTurnEntity): Promise<void> {
  if (turn.requestedByUserId === null) return;
  // IDX_bot_turn_conversation; this turn's own row orders the next one, in
  // the database's precision.
  const [held]: [{ id: string }[], number] = await manager.query(
    `UPDATE bot_turn SET "heldForTurnId" = next.id
       FROM (SELECT n.id, n."steer", n."status"
               FROM bot_turn n, bot_turn this
              WHERE this."organizationId" = $1 AND this.id = $2
                AND n."organizationId" = $1 AND n."conversationId" = this."conversationId"
                AND n."requestedByUserId" = $3 AND n.id <> $2
                AND (n."createdAt", n.id) > (this."createdAt", this.id)
                AND NOT ${takenSteer('n')}
              ORDER BY n."createdAt", n.id
              LIMIT 1) next
      WHERE bot_turn."organizationId" = $1 AND bot_turn.id = $2
        AND next."steer" AND next."status" = 'queued'
      RETURNING next.id`,
    [turn.organizationId, turn.id, turn.requestedByUserId],
  );
  const next = held[0]?.id;
  if (next) turn.holdReplyFor(next);
}

/**
 * Locks the bot's row for the rest of the transaction: the one lock a send
 * and the end of a turn take turns on, so only one of them decides which
 * turn is due. `FOR NO KEY UPDATE` leaves the bot's turns free to reference
 * it. Whether the bot is still there.
 */
export async function lockBot(
  manager: EntityManager,
  turn: Pick<BotTurnEntity, 'organizationId' | 'botId'>,
): Promise<boolean> {
  const bot: unknown[] = await manager.query(
    `SELECT id FROM bot WHERE "organizationId" = $1 AND id = $2 FOR NO KEY UPDATE`,
    [turn.organizationId, turn.botId],
  );
  return bot.length > 0;
}

/**
 * The line of the card the bot has waiting, of any kind, or null: a bot has
 * one card up at a time, an approval, a card of questions or a form. Read under
 * `lockBot`, so two cards raised at once see each other.
 */
export async function waitingCardWithin(
  manager: EntityManager,
  organizationId: string,
  botId: string,
): Promise<string | null> {
  // UQ_bot_approval_pending, UQ_bot_question_pending, UQ_bot_form_pending.
  const rows: { summary: string }[] = await manager.query(
    `SELECT summary FROM bot_approval WHERE "organizationId" = $1 AND "botId" = $2 AND status = 'pending'
     UNION ALL
     SELECT summary FROM bot_question WHERE "organizationId" = $1 AND "botId" = $2 AND status = 'pending'
     UNION ALL
     SELECT summary FROM bot_form WHERE "organizationId" = $1 AND "botId" = $2 AND status = 'pending'
     LIMIT 1`,
    [organizationId, botId],
  );
  return rows[0]?.summary ?? null;
}

/**
 * Stages the job that runs `turnId`, in the transaction that made it due: a
 * turn nobody waits on (`background`) on a queue of its own, so one that runs
 * for hours never holds a slot a message from a person or a bot waits on.
 */
async function stageRun(
  outbox: OutboxService,
  manager: EntityManager,
  botId: string,
  turnId: string,
  lane: BotTurnLane,
  correlationId: string | null,
): Promise<void> {
  await outbox.stageJob(manager, {
    queue: lane === 'background' ? QUEUE_NAMES.BOT_BACKGROUND_TURNS : QUEUE_NAMES.BOT_TURNS,
    jobName: RUN_BOT_TURN_JOB,
    payload: { turnId },
    reason: `bot ${botId}: turn ${turnId} is next`,
    aggregateId: turnId,
    correlationId,
  });
}

/**
 * After a turn ends, the bot's next queued turn is due, unless another of its
 * turns is running (that one stages the next when it ends): the oldest of the
 * first lane that has one (`BOT_TURN_LANES`), so your messages go before what
 * other bots sent.
 */
async function stageNext(
  outbox: OutboxService,
  manager: EntityManager,
  turn: BotTurnEntity,
  correlationId: string | null,
): Promise<void> {
  // IDX_bot_turn_active.
  const next: { id: string; lane: BotTurnLane }[] = await manager.query(
    `SELECT id, lane FROM bot_turn
      WHERE "organizationId" = $1 AND "botId" = $2 AND "status" = 'queued'
        AND NOT EXISTS (
          SELECT 1 FROM bot_turn r
           WHERE r."organizationId" = $1 AND r."botId" = $2 AND r."status" = 'running'
        )
      ORDER BY ${LANE_ORDER}, "createdAt", id LIMIT 1`,
    [turn.organizationId, turn.botId],
  );
  if (next[0]) {
    await stageRun(outbox, manager, turn.botId, next[0].id, next[0].lane, correlationId);
  }
}

/**
 * What a chain holds, read under its lock (`checkBotChain`): the bots of its
 * turns, the first one's included, and how many turns bots queued on other
 * bots in it, answers to asks not counted.
 */
async function chainStateWithin(
  manager: EntityManager,
  organizationId: string,
  chainId: string,
): Promise<BotChainState> {
  // PK_bot_turn for the first turn, IDX_bot_turn_chain for the rest; an OR
  // of the two would scan the workspace's turns instead.
  const bots: { botId: string }[] = await manager.query(
    `SELECT "botId" FROM bot_turn WHERE id = $2 AND "organizationId" = $1
     UNION
     SELECT "botId" FROM bot_turn WHERE "organizationId" = $1 AND "chainId" = $2`,
    [organizationId, chainId],
  );
  // IDX_bot_turn_chain.
  const [{ asks }]: { asks: number }[] = await manager.query(
    `SELECT count(*)::int AS asks FROM bot_turn
      WHERE "organizationId" = $1 AND "chainId" = $2 AND "lane" = 'bots' AND "answersTurnId" IS NULL`,
    [organizationId, chainId],
  );
  return { bots: bots.map((row) => row.botId), asks };
}
