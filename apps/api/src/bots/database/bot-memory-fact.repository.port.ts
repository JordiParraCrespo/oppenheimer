import type { AccessScope } from '@oppenheimer/backend-authz';
import type { KeysetCursor, KeysetPage } from '@oppenheimer/backend-ddd';
import type { BotId, BotMemoryOrder, OrganizationId } from '@oppenheimer/shared';
import type { Option } from 'oxide.ts';
import type { ListPage, ListPageRequest } from '../../config/list-page';
import type { BotMemoryFactEntity } from '../domain/memory/bot-memory-fact.entity';
import type { MemoryWrites } from '../domain/memory/memory-save.policy';

/**
 * How adding to what a bot keeps a few of went: `full` at the most it keeps,
 * `missing` when the bot is gone.
 */
// allow(repeated-set): a session's terminal watches are capped by their own module, for rows of its own
export type BotCappedInsertOutcome = 'inserted' | 'full' | 'missing';

export interface BotMemoryFactRepositoryPort {
  /**
   * A bot's facts and the `person` facts its owner's other bots keep, newest
   * first; a shared fact names the bot that keeps it (`botId`).
   */
  findAll(scope: AccessScope, botId: BotId): Promise<BotMemoryFactEntity[]>;
  /** One page of what `findAll` answers, in `order`, and how many there are in all. */
  findPageForBot(
    scope: AccessScope,
    botId: BotId,
    order: BotMemoryOrder,
    page: ListPageRequest,
  ): Promise<ListPage<BotMemoryFactEntity>>;
  /**
   * One page of the `person` facts the caller's own bots keep about them,
   * newest first on `(createdAt, id)` across the bots, at most `limit`, after
   * `after` when it is given: Settings → Memory, where each is changed on the
   * bot that keeps it.
   */
  findAboutPerson(
    scope: AccessScope,
    limit: number,
    after?: KeysetCursor,
  ): Promise<KeysetPage<BotMemoryFactEntity>>;
  /** How many `person` facts the caller's own bots keep about them. */
  countAboutPerson(scope: AccessScope): Promise<number>;
  /** The same, for a turn the worker runs in the bot's workspace. */
  findAllForTurn(organizationId: OrganizationId, botId: BotId): Promise<BotMemoryFactEntity[]>;
  /** One of the bot's own facts; a fact shared by another bot is that bot's to change. */
  findOneById(
    scope: AccessScope,
    botId: BotId,
    factId: string,
  ): Promise<Option<BotMemoryFactEntity>>;
  /**
   * The fact, unless the bot already keeps `max`: counted under a lock on the
   * bot's row, so two adds at once cannot both take the last place. With
   * `makeRoom`, a full memory deletes the bot's oldest `log` fact first, and
   * is `full` only when it keeps none. `missing` when the bot is gone.
   */
  insert(
    fact: BotMemoryFactEntity,
    max: number,
    makeRoom?: boolean,
  ): Promise<BotCappedInsertOutcome>;
  /** Write what the fact's edits changed; the rest keeps what a concurrent edit wrote. */
  save(fact: BotMemoryFactEntity): Promise<'saved' | 'missing'>;
  /**
   * Several facts of one bot in one write. `decide` is handed those of `ids`
   * that the bot still keeps, locked, and says what to write; when it answers
   * `conflicts`, or the bot would keep more than `max`, nothing is written.
   */
  saveTogether(
    bot: { organizationId: OrganizationId; id: string },
    ids: readonly string[],
    max: number,
    decide: (kept: BotMemoryFactEntity[]) => MemoryWrites | { conflicts: string[] },
  ): Promise<'saved' | 'full' | 'missing' | { conflicts: string[] }>;
  delete(fact: BotMemoryFactEntity): Promise<void>;
  /** Every fact of the bot, and its latest dream, which an undo would bring them back from. */
  clear(bot: { organizationId: OrganizationId; id: string }): Promise<void>;
}

/** What the chat reads of a bot's memory when the worker runs its turn or its dream. */
export type BotMemoryFactReader = Pick<BotMemoryFactRepositoryPort, 'findAllForTurn'>;
