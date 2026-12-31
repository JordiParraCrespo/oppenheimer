import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { ScopedRepositoryBase } from '@oppenheimer/backend-authz';
import type { BotGoalEnding } from '@oppenheimer/shared';
import { None, type Option, Some } from 'oxide.ts';
import { DataSource, type EntityManager, type Repository } from 'typeorm';
import { BotResource } from '../../bots/bots.resource';
import type { BotGoalEntity } from '../domain/follow-ups/bot-goal.entity';
import {
  type AskedGoal,
  GOAL_KEY_PREFIX,
  type GoalCaller,
  mayActOnGoal,
} from '../domain/follow-ups/bot-goal.policy';
import type { BotMessageEntity } from '../domain/messages/bot-message.entity';
import type { BotRateLimit } from '../domain/turns/bot-rate-limit.policy';
import { BotGoalMapper } from './bot-goal.mapper';
import { BotGoalOrmEntity } from './bot-goal.orm-entity';
import type { BotGoalRepositoryPort, GoalTurnSpend } from './bot-goal.repository.port';
import { endGoalWithin } from './bot-ledger.repository';
import { BotMessageWriteRepository } from './bot-message-write.repository';

@Injectable()
export class BotGoalRepository
  extends ScopedRepositoryBase<BotGoalOrmEntity>
  implements BotGoalRepositoryPort
{
  protected readonly resource = BotResource;
  protected readonly alias = 'goal';

  constructor(
    @InjectRepository(BotGoalOrmEntity)
    protected readonly repository: Repository<BotGoalOrmEntity>,
    private readonly dataSource: DataSource,
    private readonly mapper: BotGoalMapper,
    private readonly messages: BotMessageWriteRepository,
  ) {
    super();
  }

  async findForBot(organizationId: string, botId: string): Promise<BotGoalEntity | null> {
    // UQ_bot_goal_bot.
    const record = await this.repository.findOne({ where: { organizationId, botId } });
    return record ? this.mapper.toDomain(record) : null;
  }

  findCaller(goal: BotGoalEntity, turnId: string): Promise<Option<GoalCaller>> {
    return findCallerWithin(this.dataSource.manager, goal, turnId);
  }

  set(goal: BotGoalEntity): Promise<BotGoalEntity | 'newer' | null> {
    return this.dataSource.transaction(async (manager) => {
      const previous = await lockGoalWithin(manager, goal);
      if (previous) {
        const caller = await findCallerWithin(manager, previous, goal.originTurnId);
        const mayReplace = caller.mapOr(false, (turn) =>
          mayActOnGoal(this.mapper.toDomain(previous), turn),
        );
        if (!mayReplace) return 'newer';
      }
      return replaceGoalWithin(manager, this.mapper, goal, previous);
    });
  }

  pause(goal: BotGoalEntity, line: BotMessageEntity): Promise<boolean> {
    return this.dataSource.transaction(async (manager) => {
      // Its spend is not this write's: `countTurnSpend` adds each turn's once.
      const { pausedAt, pauseReason, pauseNote, claim, waitingFor, waitingUntil } =
        this.mapper.toPersistence(goal);
      const result = await manager
        .createQueryBuilder()
        .update(BotGoalOrmEntity)
        .set({ pausedAt, pauseReason, pauseNote, claim, waitingFor, waitingUntil })
        .where('id = :id AND continuations = :at AND "pausedAt" IS NULL', {
          id: goal.id,
          at: goal.continuationsAtLoad,
        })
        .execute();
      if (result.affected !== 1) return false;
      await this.messages.insertWithin(manager, line);
      goal.markPersisted();
      return true;
    });
  }

  countTurnSpend(goal: BotGoalEntity, turn: GoalTurnSpend): Promise<boolean> {
    return this.dataSource.transaction(async (manager) => {
      const [, marked]: [unknown[], number] = await manager.query(
        `UPDATE "bot_turn" SET "goalSpendCountedAt" = now()
          WHERE "id" = $1 AND "organizationId" = $2 AND "goalSpendCountedAt" IS NULL`,
        [turn.id, goal.organizationId],
      );
      if (marked !== 1) return false;
      // Added to what the row holds, never written from a loaded copy, so no
      // other write to the goal can drop or repeat it.
      await manager.query(
        `UPDATE "bot_goal"
            SET "tokensUsed" = "tokensUsed" + $3,
                "idleTurns" = CASE WHEN $4 THEN 0 ELSE "idleTurns" + 1 END,
                "updatedAt" = now()
          WHERE "id" = $1 AND "organizationId" = $2`,
        [goal.id, goal.organizationId, Math.max(0, Math.round(turn.tokens)), turn.calledTools],
      );
      return true;
    });
  }

  async claim(goal: BotGoalEntity): Promise<boolean> {
    // Only a running goal takes a claim: one the bot paused in the same turn
    // is the person's to resume, and its reviewer would read a stale claim.
    const result = await this.repository
      .createQueryBuilder()
      .update(BotGoalOrmEntity)
      .set({ claim: goal.claim })
      .where('id = :id AND "organizationId" = :organizationId AND "pausedAt" IS NULL', {
        id: goal.id,
        organizationId: goal.organizationId,
      })
      .execute();
    return result.affected === 1;
  }

  end(goal: BotGoalEntity, ending: BotGoalEnding, line: BotMessageEntity | null): Promise<boolean> {
    return this.dataSource.transaction(async (manager) => {
      if (!(await endGoalWithin(manager, goal, ending))) return false;
      if (line) await this.messages.insertWithin(manager, line);
      return true;
    });
  }
}

/**
 * When a goal was asked for, as SQL over `bot_goal goal` and its `bot_turn origin`:
 * when that turn was queued, or took the last of the person's messages before
 * it set the goal.
 */
const GOAL_ASKED_AT = `greatest(origin."createdAt",
  (SELECT max(asked."createdAt") FROM bot_message asked
    WHERE asked."organizationId" = goal."organizationId" AND asked."turnId" = goal."originTurnId"
      AND asked.role = 'user' AND asked."createdAt" <= goal."createdAt"))`;

/** The turn that calls a tool about `goal`; `None` when either is gone. */
async function findCallerWithin(
  manager: EntityManager,
  goal: Pick<BotGoalOrmEntity, 'id' | 'organizationId'>,
  turnId: string,
): Promise<Option<GoalCaller>> {
  // PK_bot_goal; PK_bot_turn, twice; IDX_bot_message_turn, twice.
  const [caller]: GoalCaller[] = await manager.query(
    `SELECT turn.id, turn."sourceKey", turn."createdAt" AS "queuedAt",
            (SELECT max(message."createdAt") FROM bot_message message
              WHERE message."organizationId" = goal."organizationId" AND message."turnId" = turn.id
                AND message.role = 'user') AS "toldAt",
            ${GOAL_ASKED_AT} AS "goalAskedAt"
       FROM bot_goal goal
       JOIN bot_turn origin ON origin.id = goal."originTurnId"
       JOIN bot_turn turn ON turn."organizationId" = goal."organizationId"
      WHERE goal."organizationId" = $1 AND goal.id = $2 AND turn.id = $3`,
    [goal.organizationId, goal.id, turnId],
  );
  return caller ? Some(caller) : None;
}

/** The goal the bot has, with when it was asked for; null when it has none. */
export async function findAskedGoalWithin(
  manager: EntityManager,
  bot: Pick<BotGoalEntity, 'organizationId' | 'botId'>,
): Promise<AskedGoal | null> {
  // UQ_bot_goal_bot; PK_bot_turn; IDX_bot_message_turn.
  const [goal]: AskedGoal[] = await manager.query(
    `SELECT goal."originTurnId", ${GOAL_ASKED_AT} AS "askedAt"
       FROM bot_goal goal
       JOIN bot_turn origin ON origin.id = goal."originTurnId"
      WHERE goal."organizationId" = $1 AND goal."botId" = $2`,
    [bot.organizationId, bot.botId],
  );
  return goal ?? null;
}

/** The bot's goal, its row locked until the transaction ends, so what replaces it is decided on the goal there is. */
function lockGoalWithin(
  manager: EntityManager,
  { organizationId, botId }: Pick<BotGoalEntity, 'organizationId' | 'botId'>,
): Promise<BotGoalOrmEntity | null> {
  // UQ_bot_goal_bot.
  return manager.findOne(BotGoalOrmEntity, {
    where: { organizationId, botId },
    lock: { mode: 'pessimistic_write' },
  });
}

/**
 * Sets the goal a person's `/goal` asks for inside a transaction, always in
 * place of the one the bot has, and answers the one it replaced. The old one
 * goes first, under its row lock, so UQ_bot_goal_bot holds and two sets at once
 * leave the later one standing. `BotTurnRepository.enqueueWithGoal` calls it in the transaction
 * that queues the turn setting it, after the turn's row (the origin's key).
 */
export async function setGoalWithin(
  manager: EntityManager,
  mapper: BotGoalMapper,
  goal: BotGoalEntity,
): Promise<BotGoalEntity | null> {
  return replaceGoalWithin(manager, mapper, goal, await lockGoalWithin(manager, goal));
}

async function replaceGoalWithin(
  manager: EntityManager,
  mapper: BotGoalMapper,
  goal: BotGoalEntity,
  previous: BotGoalOrmEntity | null,
): Promise<BotGoalEntity | null> {
  // The goal it replaces ends here, and the ledger says so: nothing else will.
  if (previous) await endGoalWithin(manager, previous, 'replaced');
  await manager.insert(BotGoalOrmEntity, mapper.toPersistence(goal));
  return previous ? mapper.toDomain(previous) : null;
}

/**
 * Claims the goal's next continuation inside a transaction that queues it
 * (`BotTurnRepository.enqueueContinuation`): its count, with what the ended
 * turn changed (a claim the reviewer turned down, a pause the owner lifted;
 * its spend is `countTurnSpend`'s), conditional on the count it was loaded at and on
 * it still running (or, `resuming`, still paused). False when the goal was
 * deleted (stopped, ended, replaced), paused meanwhile, or another end
 * claimed the count first. The row lock it takes is the one a Stop's delete takes,
 * so the two cannot both win.
 */
export async function claimContinuationWithin(
  manager: EntityManager,
  mapper: BotGoalMapper,
  goal: BotGoalEntity,
  /** The owner resumes a paused goal: the claim is on it still being paused, not running. */
  resuming: boolean,
): Promise<boolean> {
  // `advance` ended any wait the goal held for: the write carries what it left.
  // Its spend is not this write's (`countTurnSpend`); a resume clears idleness.
  const {
    continuations,
    waitingFor,
    waitingUntil,
    idleTurns,
    claim,
    pausedAt,
    pauseReason,
    pauseNote,
  } = mapper.toPersistence(goal);
  const result = await manager
    .createQueryBuilder()
    .update(BotGoalOrmEntity)
    .set({
      continuations,
      waitingFor,
      waitingUntil,
      ...(resuming ? { idleTurns } : {}),
      claim,
      pausedAt,
      pauseReason,
      pauseNote,
    })
    .where(`id = :id AND continuations = :at AND "pausedAt" IS ${resuming ? 'NOT NULL' : 'NULL'}`, {
      id: goal.id,
      at: goal.continuationsAtLoad,
    })
    .execute();
  if (result.affected !== 1) return false;
  goal.markPersisted();
  return true;
}

/**
 * Holds the ended turn's own goal for `limit` (`BotGoalEntity.hold`), in the
 * transaction that stages its held decision (`BotTurnRepository.finish`), so
 * the row says what the queue holds. The bot's goal is read under the lock a
 * Stop's delete takes (`UQ_bot_goal_bot`); one the turn does not hold
 * (`isHeldBy`: a goal set in its place while it ran) is left as it is, and a
 * goal that is gone writes nothing.
 */
export async function holdGoalWithin(
  manager: EntityManager,
  mapper: BotGoalMapper,
  turn: { organizationId: string; botId: string; id: string; sourceKey: string | null },
  limit: BotRateLimit,
): Promise<void> {
  const record = await manager.findOne(BotGoalOrmEntity, {
    where: { organizationId: turn.organizationId, botId: turn.botId },
    lock: { mode: 'pessimistic_write' },
  });
  if (!record) return;
  const goal = mapper.toDomain(record);
  // A paused goal waits on nothing; marking it would also move `updatedAt`
  // past its pause, and the spend the pause still owes would be refused.
  if (!goal.isHeldBy(turn) || goal.paused) return;
  goal.hold(limit);
  const { waitingFor, waitingUntil } = mapper.toPersistence(goal);
  await manager.update(BotGoalOrmEntity, { id: goal.id }, { waitingFor, waitingUntil });
}

/**
 * Whether a turn's end owes its bot's goal a decision: it is the turn that
 * set the goal or one of its continuations. Read in the end's transaction,
 * so a goal set in this very turn is seen (`IDX_bot_goal_origin_turn`, or the
 * key the continuation carries).
 */
export async function owesGoalWithin(
  manager: EntityManager,
  turn: { organizationId: string; botId: string; id: string; sourceKey: string | null },
): Promise<boolean> {
  if (turn.sourceKey?.startsWith(GOAL_KEY_PREFIX)) return true;
  const set: unknown[] = await manager.query(
    `SELECT 1 FROM bot_goal WHERE "organizationId" = $1 AND "originTurnId" = $2`,
    [turn.organizationId, turn.id],
  );
  return set.length > 0;
}
