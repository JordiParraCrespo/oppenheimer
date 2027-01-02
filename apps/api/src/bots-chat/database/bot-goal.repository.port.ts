import type { BotGoalEnding, BotId, OrganizationId } from '@oppenheimer/shared';
import type { Option } from 'oxide.ts';
import type { BotGoalEntity } from '../domain/follow-ups/bot-goal.entity';
import type { GoalCaller } from '../domain/follow-ups/bot-goal.policy';
import type { BotMessageEntity } from '../domain/messages/bot-message.entity';

export interface BotGoalRepositoryPort {
  /** The bot's goal, if it has one. */
  findForBot(organizationId: OrganizationId, botId: BotId): Promise<Option<BotGoalEntity>>;
  /** The turn that calls a tool about `goal`, with when each was asked; `None` when either is gone. */
  findCaller(goal: BotGoalEntity, turnId: string): Promise<Option<GoalCaller>>;
  /**
   * Sets the goal a turn's `set_goal` asks for (its `originTurnId`) in place of
   * the one the bot had; answers the one replaced. `newer`, and nothing
   * written, when that turn may not act on the goal there is (`mayActOnGoal`),
   * read under the lock on it.
   */
  set(goal: BotGoalEntity): Promise<BotGoalEntity | 'newer' | null>;
  /**
   * Ends the goal, writes how it ended to the ledger (`bot_goal_end`) and the
   * line that says it, in one transaction; false, and nothing written, when it
   * had already ended.
   */
  end(goal: BotGoalEntity, ending: BotGoalEnding, line: BotMessageEntity | null): Promise<boolean>;
  /**
   * Pauses the goal and writes the line that says why, in one transaction, on
   * the count it was loaded at while it ran; false, and no line, when another
   * writer moved it first (ended, paused, continued). What it spent is not
   * this write's: `countTurnSpend` adds each turn's.
   */
  pause(goal: BotGoalEntity, line: BotMessageEntity): Promise<boolean>;
  /**
   * Adds what one of the goal's turns spent (its tokens, and whether it went
   * idle) to the goal, once per turn whatever writes the goal saw since: the
   * turn is marked counted in the same transaction, and the add is to what
   * the row holds, never a loaded copy. False when the turn was counted
   * already, and nothing is added.
   */
  countTurnSpend(goal: BotGoalEntity, turn: GoalTurnSpend): Promise<boolean>;
  /** Stores the bot's claim that the goal is met; false when the goal is gone or paused. */
  claim(goal: BotGoalEntity): Promise<boolean>;
}

/** What one turn of a goal spent: its tokens, and whether it called a tool. */
export interface GoalTurnSpend {
  id: string;
  tokens: number;
  calledTools: boolean;
}
