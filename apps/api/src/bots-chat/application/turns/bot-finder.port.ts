import type { BotId, OrganizationId } from '@oppenheimer/shared';
import type { BotEntity } from '../../../bots/domain/bot.entity';

/** The bot that work was asked by, read in its workspace. */
export interface BotFinderPort {
  /** Null when it is gone or another workspace's. */
  findBot(organizationId: OrganizationId, botId: BotId): Promise<BotEntity | null>;
}
