import { Injectable } from '@nestjs/common';
import type { BotMemoryClearRepositoryPort } from '../database/bot-memory-clear.repository.port';

/**
 * What other modules drop with a bot's memory, collected at boot through
 * `BotsModule.contributeMemoryClear` and run, in the order registered, inside
 * the clear. With none it throws: a clear that drops the facts alone leaves the
 * dream whose undo would bring them back.
 */
@Injectable()
export class BotMemoryClearRegistry {
  private readonly contributions: BotMemoryClearRepositoryPort[] = [];

  registerAll(contributions: readonly BotMemoryClearRepositoryPort[]): void {
    for (const contribution of contributions) {
      if (!this.contributions.includes(contribution)) this.contributions.push(contribution);
    }
  }

  async clearWithin(
    ...args: Parameters<BotMemoryClearRepositoryPort['clearWithin']>
  ): Promise<void> {
    if (this.contributions.length === 0) {
      // allow(plain-error): a wiring fault no client can act on; BotsChatModule always contributes one
      throw new Error('Nothing was contributed to clear with a bot’s memory');
    }
    for (const contribution of this.contributions) await contribution.clearWithin(...args);
  }
}
