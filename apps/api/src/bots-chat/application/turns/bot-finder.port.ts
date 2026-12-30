import type { BotEntity } from '../../../bots/domain/bot.entity';

/** The bot that work was asked by, read in its workspace. */
export interface BotFinderPort {
  /** Null when it is gone or another workspace's. */
  findBot(organizationId: string, botId: string): Promise<BotEntity | null>;
}
