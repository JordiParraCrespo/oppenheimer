import type { EntityManager } from 'typeorm';
import type { BotRef } from './bot-chat-state.repository.port';

/**
 * What another module keeps of a bot's memory and drops when the owner clears
 * it, on the clear's own transaction and under its lock on the bot: left
 * behind, it could bring the cleared facts back. The module that owns the rows
 * implements it, through `BotsModule.contributeMemoryClear`.
 */
export interface BotMemoryClearRepositoryPort {
  clearWithin(manager: EntityManager, bot: BotRef): Promise<void>;
}
