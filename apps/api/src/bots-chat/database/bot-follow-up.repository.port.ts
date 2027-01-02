import type { KeysetCursor, KeysetPage } from '@oppenheimer/backend-ddd';
import type { BotFollowUpStatus, BotId, OrganizationId } from '@oppenheimer/shared';
import type { Option } from 'oxide.ts';
import type { BotFollowUpEntity } from '../domain/follow-ups/bot-follow-up.entity';

/** One page of a bot's follow-ups, and how many it has in the status asked for. */
export interface BotFollowUpPage extends KeysetPage<BotFollowUpEntity> {
  total: number;
}

import type { FollowUpJob } from '../domain/follow-ups/bot-follow-up.policy';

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
  findOne(organizationId: OrganizationId, followUpId: string): Promise<Option<BotFollowUpEntity>>;
  /** The bot's active follow-up of a condition, if it has one. */
  findActive(
    organizationId: OrganizationId,
    botId: BotId,
    conditionKey: string,
  ): Promise<Option<BotFollowUpEntity>>;
  /** A bot's follow-ups, the active ones first, then the newest ended; at most `limit`. */
  findForBot(
    organizationId: OrganizationId,
    botId: BotId,
    limit: number,
  ): Promise<BotFollowUpEntity[]>;
  /**
   * One page of a bot's follow-ups in one status (every status when none is
   * named), newest first, after `after` when it is given; `total` counts the
   * whole status, not the page.
   */
  findPage(
    organizationId: OrganizationId,
    botId: BotId,
    status: BotFollowUpStatus | undefined,
    limit: number,
    after?: KeysetCursor,
  ): Promise<BotFollowUpPage>;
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
