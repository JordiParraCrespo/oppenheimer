import type { BotFollowUpEntity } from '../domain/bot-follow-up.entity';
import type { FollowUpJob } from '../domain/bot-follow-up.policy';

export interface BotFollowUpRepositoryPort {
  /**
   * Stores a new follow-up and stages its first job, in one transaction; or,
   * when the bot already follows that condition, stores nothing and answers
   * the one it follows (`UQ_bot_follow_up_active_condition`).
   */
  start(
    followUp: BotFollowUpEntity,
    job: FollowUpJob,
    correlationId: string | null,
  ): Promise<{ kind: 'started' } | { kind: 'existing'; followUp: BotFollowUpEntity }>;
  /** By id, in the workspace: a due job's read, a look's, a cancel's. */
  findOne(organizationId: string, followUpId: string): Promise<BotFollowUpEntity | null>;
  /** The bot's active follow-up of a condition, if it has one. */
  findActive(
    organizationId: string,
    botId: string,
    conditionKey: string,
  ): Promise<BotFollowUpEntity | null>;
  /** A bot's follow-ups, the active ones first, then the newest ended; at most `limit`. */
  findForBot(organizationId: string, botId: string, limit: number): Promise<BotFollowUpEntity[]>;
  /**
   * Writes it at the version it was loaded at, staging `job` in the same
   * transaction. Whether this write won; a loser writes and stages nothing.
   */
  write(
    followUp: BotFollowUpEntity,
    job: FollowUpJob | null,
    correlationId: string | null,
  ): Promise<boolean>;
}
