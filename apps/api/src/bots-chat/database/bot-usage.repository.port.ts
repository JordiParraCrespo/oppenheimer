import type { BotId, BotModelCallPurpose, BotUsage, OrganizationId } from '@oppenheimer/shared';
import type { BotModelCall } from '../domain/turns/bot-usage.policy';

export interface BotUsageRepositoryPort {
  /** Records one call a bot made outside its turns, and adds it to the bots' ledger (origin `background`). */
  recordCall(call: BotModelCall): Promise<void>;
  /** What the bot's chat has spent: its turns that ran, by model, and its other calls by purpose. */
  findForBot(organizationId: OrganizationId, botId: BotId): Promise<BotUsage>;
  /** When the bot last made a call for `purpose`, among those its chat still counts; null for none. */
  lastCallAt(
    organizationId: OrganizationId,
    botId: BotId,
    purpose: BotModelCallPurpose,
  ): Promise<Date | null>;
}
