import type { BotId, OrganizationId } from '@oppenheimer/shared';
import type { DreamedFact, DreamState, StoredDream } from '../domain/memory/bot-dream.policy';

/** What the trigger weighs: the facts a dream would rewrite, and the writes since the last one. */
export interface DreamWeight {
  rewritable: number;
  /** The bot's facts written since its last dream that wrote, or since it began. */
  writesSince: number;
  /** When a dream was last staged or asked for, whether or not it wrote anything. */
  lastDreamAt: Date | null;
}

/** A dream to store: the facts it read, by id and when each was last written, and what replaces them. */
export interface DreamWrite {
  id: string;
  organizationId: OrganizationId;
  botId: BotId;
  read: readonly { id: string; updatedAt: Date }[];
  facts: readonly DreamedFact[];
  note: string | null;
}

/** How writing a dream went; only `applied` wrote anything. */
export type DreamApplyOutcome = 'applied' | 'changed' | 'missing';

export interface BotMemoryDreamRepositoryPort {
  /** The bot's latest dream, in its workspace, and whether one its owner asked for is under way. */
  findState(organizationId: OrganizationId, botId: BotId): Promise<DreamState>;
  /** How many facts the bot wrote itself, how many it wrote since its last dream, and when one last started. */
  weigh(organizationId: OrganizationId, botId: BotId): Promise<DreamWeight>;
  /**
   * Replaces the facts the dream read with the ones it wrote, but for those it
   * left as they were, which stay the same rows, and stores the dream with the facts it replaced, under a lock on the bot's row and on
   * each of its facts.
   * `changed` when the bot's facts are no longer the ones it read (a save, an
   * edit or a forget came first): nothing is written, and the next dream
   * reads them again. `missing` when the bot is gone.
   */
  apply(dream: DreamWrite, max: number): Promise<DreamApplyOutcome>;
  /**
   * Puts back the facts the bot's latest dream replaced, and deletes those it
   * wrote that the owner has not edited since; what was saved since stays,
   * the bot's own oldest `log` facts making room past `max`. The dream as it was undone, or null when there is none to undo.
   */
  undo(organizationId: OrganizationId, botId: BotId, max: number): Promise<StoredDream | null>;
  /**
   * Whether no curation was staged for the bot within `intervalMs`: the cheap
   * question to ask before reading its skills. An answer, not a claim; the
   * day is claimed by `stageCuration`.
   */
  isCurationDue(organizationId: OrganizationId, botId: BotId, intervalMs: number): Promise<boolean>;
  /**
   * Stages the skill curator's run, `delayMs` from now so the bot is idle by
   * then, unless one was staged within `intervalMs`: the day is claimed in the
   * bot's upkeep row's own write, as the dream's is. Whether this call staged it.
   */
  stageCuration(
    organizationId: OrganizationId,
    botId: BotId,
    timing: { intervalMs: number; delayMs: number },
    correlationId: string | null,
  ): Promise<boolean>;
  /**
   * Stages a dream the trigger owes the bot, unless one was staged or asked
   * for within `intervalMs`: the slot is claimed in the same write, so a job
   * that fails and is retried still runs, and two turns ending at once stage
   * one. Whether this call staged it.
   */
  stageDream(
    organizationId: OrganizationId,
    botId: BotId,
    intervalMs: number,
    correlationId: string | null,
  ): Promise<boolean>;
  /**
   * Its owner's Tidy now: marks a dream under way and stages it, in one
   * write, so the console reads `pending` until the job settles it.
   */
  requestDream(
    organizationId: OrganizationId,
    botId: BotId,
    correlationId: string | null,
  ): Promise<void>;
  /** The dream job is done, whatever it came to: nothing is under way any more. */
  settle(organizationId: OrganizationId, botId: BotId): Promise<void>;
}
