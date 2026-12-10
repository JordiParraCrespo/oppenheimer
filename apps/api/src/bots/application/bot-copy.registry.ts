import { Injectable } from '@nestjs/common';
import type { BotCopyRepositoryPort } from '../database/bot-copy.repository.port';

/**
 * What other modules copy to a duplicate, collected at boot through
 * `BotsModule.contributeCopy` and run, in the order registered, inside the
 * duplicate's insert.
 */
@Injectable()
export class BotCopyRegistry {
  private readonly contributions: BotCopyRepositoryPort[] = [];

  registerAll(contributions: readonly BotCopyRepositoryPort[]): void {
    for (const contribution of contributions) {
      if (!this.contributions.includes(contribution)) this.contributions.push(contribution);
    }
  }

  async copyWithin(...args: Parameters<BotCopyRepositoryPort['copyWithin']>): Promise<void> {
    for (const contribution of this.contributions) await contribution.copyWithin(...args);
  }
}
