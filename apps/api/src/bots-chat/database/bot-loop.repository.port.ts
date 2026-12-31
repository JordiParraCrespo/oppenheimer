import type { BotId, OrganizationId } from '@oppenheimer/shared';
import type { Option } from 'oxide.ts';
import type { BotLoopEntity } from '../domain/follow-ups/bot-loop.entity';
import type { BotMessageEntity } from '../domain/messages/bot-message.entity';

export interface BotLoopRepositoryPort {
  /** The bot's loop, if it has one. */
  findForBot(organizationId: OrganizationId, botId: BotId): Promise<Option<BotLoopEntity>>;
  /** The worker's read: by id alone, the job carries nothing else it can trust. */
  findForRun(loopId: string): Promise<Option<BotLoopEntity>>;
  /**
   * Sets when the loop runs next and stages that run, conditional on the
   * count it was loaded at; false when the loop ended or a run was queued
   * meanwhile.
   */
  schedule(loop: BotLoopEntity, at: Date, correlationId: string | null): Promise<boolean>;
  /**
   * Ends the loop and writes the line that says how, in one transaction;
   * false, and no line, when it had already ended. With `ifUnchanged`, only
   * while its count and next run are as they were loaded: a decision read
   * off them is not applied to a loop that moved on meanwhile.
   */
  end(loop: BotLoopEntity, line: BotMessageEntity | null, ifUnchanged?: boolean): Promise<boolean>;
}
