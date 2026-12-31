import type { BotId, OrganizationId } from '@oppenheimer/shared';
import type { EntityManager } from 'typeorm';
import type { BotConversationRepositoryPort } from './bot-conversation.repository.port';
import { endClearedGoalWithin, recordClearedCardsWithin } from './bot-ledger.repository';
import { clearModelCallsWithin } from './bot-usage.repository';

/**
 * Deletes the console chat of a bot (its conversation's id is the bot's), in
 * the caller's transaction and under its lock on the bot. The ledger first
 * keeps what the deletes would take: the cards still waiting, and the goal
 * the chat set.
 */
export async function clearConsoleChatWithin(
  manager: EntityManager,
  conversations: BotConversationRepositoryPort,
  organizationId: OrganizationId,
  botId: BotId,
): Promise<void> {
  await recordClearedCardsWithin(manager, organizationId, botId);
  await endClearedGoalWithin(manager, organizationId, botId);
  await conversations.deleteWithin(manager, organizationId, botId);
  await manager.query(
    `DELETE FROM bot_turn WHERE "organizationId" = $1 AND "botId" = $2 AND "conversationId" = $2`,
    [organizationId, botId],
  );
  await clearModelCallsWithin(manager, organizationId, botId);
}
