import type { BotMemoryScope, BotMemoryTier } from '@oppenheimer/shared';
import type { EntityManager } from 'typeorm';
import type { BotRef } from './bot-chat-state.repository.port';

/** A fact a rewrite of the bot's memory puts in place of the ones it read. */
export interface RewrittenFact {
  id: string;
  content: string;
  tier: BotMemoryTier;
  scope: BotMemoryScope;
  createdAt: Date;
}

/**
 * A bot's memory rewritten whole by the chat (its dream), and put back when
 * that is undone. Each write runs on the transaction that records the dream,
 * which holds the lock on the bot's row, so the facts and the record of what
 * became of them never disagree.
 */
export interface BotMemoryRewriteRepositoryPort {
  /**
   * The facts of `replaced` out, `facts` in, each as the bot's own and where
   * its date puts it. One that is in both stays the same row, in its place, for
   * a line the person is typing under it: only its date is the one given, that
   * of a repeat merged into it.
   */
  swapWithin(
    manager: EntityManager,
    bot: BotRef,
    replaced: readonly string[],
    facts: readonly RewrittenFact[],
  ): Promise<void>;
  /** Deletes the facts of `ids`, but not one the owner has edited since: that is theirs. */
  takeBackWithin(manager: EntityManager, bot: BotRef, ids: readonly string[]): Promise<void>;
  /**
   * Puts back rows of `bot_memory_fact` as they were stored (`to_jsonb`), with
   * their ids, dates and places. One that is still there keeps what was done to
   * it since, and only its date goes back. `rows` is the array as the database prints it:
   * a place has more digits than a number of JavaScript keeps.
   */
  restoreWithin(manager: EntityManager, bot: BotRef, rows: string): Promise<void>;
  /** Past `max`, the bot's own oldest `log` facts make room; the person's never do. */
  trimWithin(manager: EntityManager, bot: BotRef, max: number): Promise<void>;
}
